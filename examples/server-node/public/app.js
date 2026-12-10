// Two clients against one server, using the live data protocol directly.
// Each Pane is a separate client: its own client id, its own cache, its own SSE stream.
// See docs/PROTOCOL.md for the messages used here.

const TABLE = 'orders';
const PAGE = 30;
const HEADERS = { 'Cobalt-Protocol': '1', 'Content-Type': 'application/json' };

async function api(method, path, body) {
  const res = await fetch(path, { method, headers: HEADERS, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = await res.json();
  if (!res.ok) throw new Error(json.message ?? `HTTP ${res.status}`);
  return json;
}

const el = (tag, props = {}, ...kids) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids);
  return node;
};

class Pane {
  constructor(root, title) {
    this.root = root;
    this.title = title;
    this.clientId = crypto.randomUUID();
    this.counter = 0;
    this.queue = Promise.resolve();
    this.sort = null;
    this.search = '';
    this.rows = [];
    this.total = 0;
    this.lastSeq = 0;
    this.catching = false;
    this.cells = new Map();

    this.status = el('div', { className: 'status' });
    this.table = el('table');
    const searchBox = el('input', { type: 'search', placeholder: 'Quick search' });
    let timer;
    searchBox.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        this.search = searchBox.value;
        this.refetch();
      }, 200);
    });
    const add = el('button', { type: 'button', textContent: 'Add row' });
    add.addEventListener('click', () => this.addRow());
    root.append(
      el('h2', { textContent: `${title} (client ${this.clientId.slice(0, 8)})` }),
      el('div', { className: 'bar' }, searchBox, add),
      this.table,
      this.status,
    );
    this.start();
  }

  say(text, bad = false) {
    this.status.textContent = text;
    this.status.className = bad ? 'status bad' : 'status';
  }

  async start() {
    try {
      this.info = await api('GET', `/tables/${TABLE}`);
      await this.fetchRows(true);
      this.render();
      this.openStream();
    } catch (err) {
      this.say(`Could not start: ${err.message}`, true);
    }
  }

  async fetchRows(takeSeq) {
    const res = await api('POST', `/tables/${TABLE}/blocks`, {
      type: 'blockRequest',
      table: TABLE,
      startRow: 0,
      endRow: PAGE,
      sortModel: this.sort ? [{ colKey: this.sort.key, direction: this.sort.dir }] : [],
      filters: [],
      quickSearch: this.search,
      groupColumns: [],
    });
    this.rows = res.rows;
    this.total = res.totalRows;
    // After a start or a reset, follow changes from the seq of this read.
    if (takeSeq) this.lastSeq = res.seq;
  }

  async refetch(takeSeq = false) {
    try {
      await this.fetchRows(takeSeq);
      this.render();
    } catch (err) {
      this.say(err.message, true);
    }
  }

  // Rendering

  render() {
    this.cells.clear();
    const head = el('tr');
    for (const c of this.info.columns) {
      const arrow = this.sort?.key === c.key ? (this.sort.dir === 'asc' ? ' ▲' : ' ▼') : '';
      const th = el('th', { textContent: c.key + arrow });
      th.addEventListener('click', () => this.toggleSort(c.key));
      head.append(th);
    }
    head.append(el('th'));
    const body = el('tbody');
    for (const row of this.rows) body.append(this.renderRow(row));
    this.table.replaceChildren(el('thead', {}, head), body);
    this.say(`Showing ${this.rows.length} of ${this.total} rows. Edit a cell and press Enter or leave it.`);
  }

  renderRow(row) {
    const tr = el('tr');
    for (const c of this.info.columns) {
      const td = el('td');
      const input = c.type === 'boolean' ? el('input', { type: 'checkbox' }) : el('input', { type: c.type === 'number' ? 'number' : c.type === 'date' ? 'date' : 'text' });
      if (c.type === 'boolean') td.className = 'check';
      if (c.type === 'number') input.step = 'any';
      input.disabled = !c.editable;
      input.setAttribute('aria-label', `${c.key} of ${row.key}`);
      td.append(input);
      this.cells.set(`${row.key}\n${c.key}`, { td, input });
      this.show(row, c);
      input.addEventListener('change', () => this.commit(row, c));
      tr.append(td);
    }
    const remove = el('button', { type: 'button', textContent: '✕', title: 'Remove row' });
    remove.addEventListener('click', () => this.removeRow(row));
    tr.append(el('td', { className: 'rowtools' }, remove));
    return tr;
  }

  show(row, c) {
    const cell = this.cells.get(`${row.key}\n${c.key}`);
    if (!cell) return;
    const v = row.values[c.key];
    if (c.type === 'boolean') cell.input.checked = v === true;
    else cell.input.value = v === null ? '' : String(v);
  }

  flash(row, c) {
    const cell = this.cells.get(`${row.key}\n${c.key}`);
    if (!cell) return;
    cell.td.classList.remove('flash');
    void cell.td.offsetWidth;
    cell.td.classList.add('flash');
  }

  toggleSort(key) {
    if (!this.sort || this.sort.key !== key) this.sort = { key, dir: 'asc' };
    else if (this.sort.dir === 'asc') this.sort = { key, dir: 'desc' };
    else this.sort = null;
    this.refetch();
  }

  // Sending. One mutation in flight at a time, so edits stay in order.

  send(operations) {
    const run = async () => {
      this.counter += 1;
      return api('POST', `/tables/${TABLE}/mutations`, {
        type: 'mutation',
        table: TABLE,
        clientId: this.clientId,
        mutationId: String(this.counter),
        operations,
      });
    };
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => {});
    return next;
  }

  async commit(row, c) {
    const cell = this.cells.get(`${row.key}\n${c.key}`);
    const raw = cell.input;
    let value;
    if (c.type === 'boolean') value = raw.checked;
    else if (raw.value === '') value = null;
    else value = c.type === 'number' ? Number(raw.value) : raw.value;
    const before = row.values[c.key];
    if (value === before) return;
    const baseVersion = row.version;
    cell.td.classList.add('pending');
    try {
      const res = await this.send([{ op: 'set', key: row.key, column: c.key, value, before, baseVersion }]);
      const r = res.results[0];
      if (r.status === 'applied') {
        row.values[c.key] = r.value;
        row.version = Math.max(row.version, r.version);
        this.say(`Saved ${c.key}. Server sequence ${res.seq}.`);
      } else {
        // Take the server's row when there is a conflict, otherwise put the old value back.
        if (r.current) {
          row.values = r.current.values;
          row.version = r.current.version;
        }
        this.say(`Rejected: ${r.error.message}`, true);
      }
    } catch (err) {
      this.say(`Not saved: ${err.message}`, true);
    }
    cell.td.classList.remove('pending');
    this.show(row, c);
    if (row.values[c.key] !== before) this.flash(row, c);
  }

  async addRow() {
    try {
      const res = await this.send([
        {
          op: 'add',
          key: `n-${crypto.randomUUID().slice(0, 8)}`,
          values: { customer: 'New customer', product: 'Widget', qty: 1, price: 10, shipped: false, status: 'new' },
          afterKey: null,
        },
      ]);
      const r = res.results[0];
      if (r.status === 'rejected') this.say(`Rejected: ${r.error.message}`, true);
      await this.refetch();
    } catch (err) {
      this.say(`Not saved: ${err.message}`, true);
    }
  }

  async removeRow(row) {
    try {
      const res = await this.send([{ op: 'remove', key: row.key, baseVersion: row.version }]);
      const r = res.results[0];
      if (r.status === 'rejected') this.say(`Rejected: ${r.error.message}`, true);
      await this.refetch();
    } catch (err) {
      this.say(`Not saved: ${err.message}`, true);
    }
  }

  // Receiving

  openStream() {
    this.stream?.close();
    const es = new EventSource(`/tables/${TABLE}/events?since=${this.lastSeq}`);
    this.stream = es;
    es.addEventListener('change', (m) => this.onEvent(JSON.parse(m.data)));
    es.addEventListener('heartbeat', (m) => {
      if (JSON.parse(m.data).seq > this.lastSeq) this.catchUp();
    });
    es.addEventListener('reset', async () => {
      es.close();
      await this.refetch(true);
      this.openStream();
    });
  }

  onEvent(event) {
    if (event.seq <= this.lastSeq) return;
    if (event.seq > this.lastSeq + 1) {
      this.catchUp();
      return;
    }
    this.apply(event);
  }

  async catchUp() {
    if (this.catching) return;
    this.catching = true;
    try {
      for (;;) {
        const r = await api('GET', `/tables/${TABLE}/changes?since=${this.lastSeq}&limit=100`);
        if (r.type === 'reset') {
          await this.refetch(true);
          break;
        }
        for (const e of r.events) this.apply(e);
        if (!r.hasMore) break;
      }
    } catch (err) {
      this.say(err.message, true);
    }
    this.catching = false;
  }

  apply(event) {
    this.lastSeq = event.seq;
    // Our own changes were settled by the mutation result. Everything else lands here.
    if (event.clientId === this.clientId) return;
    let stale = false;
    for (const entry of event.entries) {
      if (entry.kind === 'update') {
        const row = this.rows.find((r) => r.key === entry.key);
        if (!row || entry.version <= row.version) continue;
        row.version = entry.version;
        for (const [key, value] of Object.entries(entry.fields)) {
          row.values[key] = value;
          const cell = this.cells.get(`${row.key}\n${key}`);
          // Never overwrite a cell the user is typing in or waiting on.
          if (cell && document.activeElement !== cell.input && !cell.td.classList.contains('pending')) {
            const c = this.info.columns.find((x) => x.key === key);
            this.show(row, c);
            this.flash(row, c);
          }
        }
      } else {
        stale = true;
      }
    }
    // Adds, removes and moves shift every later row, so read the page again.
    if (stale) this.refetch();
  }
}

new Pane(document.getElementById('pane-a'), 'Client A');
new Pane(document.getElementById('pane-b'), 'Client B');
