import React, { useCallback, useDeferredValue, useMemo, useRef, useState } from 'react';
import { CobaltGrid, type CellRendererParams, type CobaltGridApi, type CellKeyEventParams, type CobaltGridColumn, type GroupRowRendererParams, type RowsReceivedParams, type SwipeActions } from '@cobalt-grid/react';
import type { CellMutation, GridRow, RowId, SortModelItem } from '@cobalt-grid/core';
import {
  BUCKETS,
  bodyFor,
  createMailStore,
  formatFullDate,
  formatListDate,
  formatSize,
  type Conversation,
  type FolderRow,
  type MailStore,
  type Message,
} from './mail-data';
import { MAIL_CSS } from './mail-styles';

/**
 * A mail client built from three panes: a folder tree, a message list and a reading pane. The two panes on the
 * left are grids. 50,000 synthesised messages sit in 20 folders, with one list row for each conversation.
 * Drag rows from the list onto a folder to move them, or drag a folder onto another to nest it.
 */

type SortKey = 'ts' | 'sender' | 'size';

const SORTS: Array<{ key: SortKey; label: string; first: 'asc' | 'desc' }> = [
  { key: 'ts', label: 'Date', first: 'desc' },
  { key: 'sender', label: 'Sender', first: 'asc' },
  { key: 'size', label: 'Size', first: 'desc' },
];

const ICON = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round', viewBox: '0 0 16 16', 'aria-hidden': true } as const;
const FlagIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg {...ICON} className={className}>
    <path d="M3.5 14V2.5M3.5 3h8l-1.8 3 1.8 3h-8" />
  </svg>
);
const TrashIcon: React.FC = () => (
  <svg {...ICON}>
    <path d="M2.5 4.5h11M6 4.5V3h4v1.5M4 4.5l.6 9h6.8l.6-9M6.7 7v4M9.3 7v4" />
  </svg>
);
const MailIcon: React.FC<{ open: boolean }> = ({ open }) => (
  <svg {...ICON}>
    {open ? <path d="M2 6.5l6-4 6 4v7H2zM2 6.5l6 4 6-4" /> : <path d="M2 3.5h12v9H2zM2 4l6 5 6-5" />}
  </svg>
);
const ClipIcon: React.FC = () => (
  <svg {...ICON} className="mail-icon">
    <path d="M12.5 7.5l-5 5a3 3 0 01-4.2-4.2l5.6-5.6a2 2 0 012.8 2.8L6.1 11a1 1 0 01-1.4-1.4l4.8-4.8" />
  </svg>
);

interface Actions {
  openConversation: (conv: Conversation, msg?: Message) => void;
  toggleRead: (conv: Conversation) => void;
  toggleFlag: (conv: Conversation) => void;
  remove: (ids: string[]) => void;
}

const MessageCell: React.FC<{ conv: Conversation; now: number; actions: React.MutableRefObject<Actions> }> = ({ conv, now, actions }) => (
  <div className="mail-msg">
    <div className="mail-line">
      <span className="mail-dot" aria-hidden="true" />
      <span className="mail-sender">{conv.sender}</span>
      {conv.flagged && <FlagIcon className="mail-icon mail-flag-on" />}
      {conv.attachment && <ClipIcon />}
      {conv.count > 1 && <span className="mail-count" title={`${conv.count} messages`}>{conv.count}</span>}
      <span className="mail-date">{formatListDate(conv.ts, now)}</span>
    </div>
    <div className="mail-line">
      <span className="mail-subject">{conv.subject}</span>
      <span className="mail-preview">{conv.preview}</span>
    </div>
    <div className="mail-actions" role="group" aria-label="Message actions">
      <button type="button" className="mail-act" data-mail-action="flag" aria-label={conv.flagged ? 'Remove flag' : 'Flag'} title="Flag" onClick={() => actions.current.toggleFlag(conv)}>
        <FlagIcon />
      </button>
      <button type="button" className="mail-act" data-mail-action="read" aria-label={conv.unread > 0 ? 'Mark read' : 'Mark unread'} title={conv.unread > 0 ? 'Mark read' : 'Mark unread'} onClick={() => actions.current.toggleRead(conv)}>
        <MailIcon open={conv.unread > 0} />
      </button>
      <button type="button" className="mail-act" data-mail-action="delete" aria-label="Delete" title="Delete" onClick={() => actions.current.remove([conv.id])}>
        <TrashIcon />
      </button>
    </div>
  </div>
);

const ThreadList: React.FC<{ conv: Conversation; now: number; openId: string | null; actions: React.MutableRefObject<Actions> }> = ({ conv, now, openId, actions }) => (
  <div className="mail-thread" role="list" aria-label={`Messages in ${conv.subject}`}>
    {conv.messages.map((m) => (
      <button
        key={m.id}
        type="button"
        role="listitem"
        className={`mail-thread-item${m.read ? '' : ' mail-unread'}`}
        aria-current={openId === m.id ? 'true' : undefined}
        onClick={() => actions.current.openConversation(conv, m)}
      >
        <span className="mail-dot" aria-hidden="true" />
        <span className="mail-sender">{m.from}</span>
        <span className="mail-preview">{m.preview}</span>
        <span className="mail-date">{formatListDate(m.ts, now)}</span>
      </button>
    ))}
  </div>
);

const initials = (name: string): string =>
  name
    .split(' ')
    .map((w) => w[0])
    .join('')
    .slice(0, 2);

const ReadingPane: React.FC<{
  conv: Conversation | undefined;
  msg: Message | undefined;
  actions: React.MutableRefObject<Actions>;
  now: number;
}> = ({ conv, msg, actions, now }) => {
  if (!conv || !msg) return <div className="mail-empty">Select a message to read it here.</div>;
  return (
    <article className="mail-read" aria-label="Message">
      <h2>{msg.subject}</h2>
      <div className="mail-read-tools">
        <button type="button" className="mail-btn" onClick={() => actions.current.toggleRead(conv)}>
          {conv.unread > 0 ? 'Mark read' : 'Mark unread'}
        </button>
        <button type="button" className="mail-btn" onClick={() => actions.current.toggleFlag(conv)}>
          {conv.flagged ? 'Remove flag' : 'Flag'}
        </button>
        <button type="button" className="mail-btn" onClick={() => actions.current.remove([conv.id])}>
          Delete
        </button>
      </div>
      <div className="mail-from">
        <span className="mail-avatar" aria-hidden="true">{initials(msg.from)}</span>
        <div>
          <strong>{msg.from}</strong>
          <span>
            {msg.address} to Jordan Reyes, {formatFullDate(msg.ts)}, {formatSize(msg.size)}
          </span>
        </div>
      </div>
      <div className="mail-body">
        {bodyFor(msg).map((p, i) => (
          <p key={i}>{p}</p>
        ))}
      </div>
      {msg.attachment && (
        <div className="mail-files">
          <span className="mail-file">{msg.attachment}</span>
        </div>
      )}
      {conv.count > 1 && (
        <>
          <h3 style={{ margin: '24px 0 4px', fontSize: 12, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#9aa2a8' }}>
            Conversation, {conv.count} messages
          </h3>
          <ThreadList conv={conv} now={now} openId={msg.id} actions={actions} />
        </>
      )}
    </article>
  );
};

// The grids are given stable props, so a change in the search box or the selection count does not redraw them
const Grid = React.memo(CobaltGrid) as typeof CobaltGrid;

const GROUPING = { columns: ['bucket'], defaultExpanded: true, groupOrder: { bucket: [...BUCKETS] } };
const TREE = { enabled: true, idField: 'id' as const, parentIdField: 'parentId' as const, defaultExpanded: true };

function useStore(): MailStore {
  return useMemo(() => createMailStore(), []);
}

export const MailDemo: React.FC = () => {
  const store = useStore();
  const [folderId, setFolderId] = useState('inbox');
  const [names, setNames] = useState<Record<string, string>>(() => Object.fromEntries(store.folders.map((f) => [f.id, f.name])));
  const [open, setOpen] = useState<{ convId: string; msgId: string } | null>(null);
  // The selection can hold every conversation of a folder, so only its size is state. The ids are read when an action needs them.
  const selectedIds = useRef<RowId[]>([]);
  const [selectedCount, setSelectedCount] = useState(0);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortModelItem[]>([{ colKey: 'ts', direction: 'desc' }]);
  const [, setTick] = useState(0);
  const deferredQuery = useDeferredValue(query);

  const listApi = useRef<CobaltGridApi<Conversation> | null>(null);
  const folderApi = useRef<CobaltGridApi<FolderRow> | null>(null);
  const actions = useRef<Actions>(null as unknown as Actions);

  /** The folder rows are plain objects the grid owns. Counts and names go in through the engine. */
  const folderRows = useMemo(() => store.folders.map((f) => ({ ...f })), [store]);
  const rows = useMemo(() => store.conversationsIn(folderId), [store, folderId]);

  const syncFolders = useCallback(
    (ids: string[]) => {
      folderApi.current?.engine.updateCells(ids.map((id) => ({ rowId: id, colKey: 'unread', value: store.unreadIn(id) })));
    },
    [store]
  );

  actions.current = {
    openConversation(conv, msg) {
      const target = msg ?? conv.messages.find((m) => !m.read) ?? conv.messages[conv.messages.length - 1];
      setOpen({ convId: conv.id, msgId: target.id });
      if (!target.read) {
        syncFolders(store.setMessageRead(conv, target, true));
        listApi.current?.engine.refreshRows([conv.id]);
      }
      setTick((t) => t + 1);
    },
    toggleRead(conv) {
      syncFolders(store.setConversationRead(conv, conv.unread > 0));
      listApi.current?.engine.refreshRows([conv.id]);
      setTick((t) => t + 1);
    },
    toggleFlag(conv) {
      store.toggleFlag(conv);
      listApi.current?.engine.refreshRows([conv.id]);
      setTick((t) => t + 1);
    },
    remove(ids) {
      const inList = ids.filter((id) => store.getConversation(id)?.folderId === folderId);
      syncFolders(store.remove(ids));
      listApi.current?.engine.removeRows(inList);
      if (open && ids.includes(open.convId)) setOpen(null);
      setTick((t) => t + 1);
    },
  };

  /** Move conversations to a folder, and take the rows out of the list that is showing */
  const moveTo = useCallback(
    (ids: string[], target: string) => {
      const leaving = ids.filter((id) => {
        const c = store.getConversation(id);
        return c !== undefined && c.folderId !== target;
      });
      if (leaving.length === 0) return;
      syncFolders(store.moveTo(leaving, target));
      listApi.current?.engine.removeRows(leaving);
      setTick((t) => t + 1);
    },
    [store, syncFolders]
  );

  const folderColumns = useMemo<Array<CobaltGridColumn<FolderRow>>>(
    () => [
      { key: 'name', title: 'Folder', flex: 1, editable: true },
      { key: 'parentId', title: 'Parent', hidden: true, editable: true },
      { key: 'unread', title: 'Unread', dataType: 'number', hidden: true },
    ],
    []
  );

  const listColumns = useMemo<Array<CobaltGridColumn<Conversation>>>(
    () => [
      { key: 'subject', title: 'Message', flex: 1, sortable: false },
      { key: 'bucket', title: 'When', hidden: true },
      { key: 'ts', title: 'Date', dataType: 'number', hidden: true },
      { key: 'sender', title: 'Sender', hidden: true, sortType: 'caseInsensitive' },
      { key: 'size', title: 'Size', dataType: 'number', hidden: true },
    ],
    []
  );

  const renderFolderCell = useCallback((p: CellRendererParams<FolderRow>) => {
    if (p.column.key !== 'name') return undefined;
    const f = p.row.data;
    return (
      <span className="mail-folder-cell">
        <span className="mail-name">{f.name}</span>
        {f.unread > 0 && <span className="mail-badge" aria-label={`${f.unread} unread`}>{f.unread.toLocaleString('en-GB')}</span>}
      </span>
    );
  }, []);

  const renderMessageCell = useCallback(
    (p: CellRendererParams<Conversation>) => (p.column.key === 'subject' ? <MessageCell conv={p.row.data} now={store.now} actions={actions} /> : undefined),
    [store]
  );

  const renderGroupRow = useCallback(
    (p: GroupRowRendererParams<Conversation>) => (
      <button type="button" className="mail-group" aria-expanded={p.expanded} onClick={p.toggle}>
        <span className="mail-chev" aria-hidden="true">{'>'}</span>
        <span className="mail-group-title">{String(p.value)}</span>
        <span className="mail-n">{p.count.toLocaleString('en-GB')}</span>
      </button>
    ),
    []
  );

  const swipeActions = useMemo<SwipeActions<Conversation>>(
    () => ({
      left: [
        { key: 'delete', label: 'Delete', tone: 'danger', onAction: ({ row }) => actions.current.remove([String(row.id)]) },
        { key: 'flag', label: 'Flag', onAction: ({ row }) => actions.current.toggleFlag(row.data) },
      ],
      right: [
        { key: 'mark-read', label: 'Read', visible: ({ row }) => row.data.unread > 0, onAction: ({ row }) => actions.current.toggleRead(row.data) },
        { key: 'mark-unread', label: 'Unread', visible: ({ row }) => row.data.unread === 0, onAction: ({ row }) => actions.current.toggleRead(row.data) },
      ],
    }),
    []
  );

  const masterDetail = useMemo(
    () => ({
      enabled: true,
      isRowMaster: (row: GridRow<Conversation>) => row.data.count > 1,
      getDetailHeight: (row: GridRow<Conversation>) => row.data.count * 38 + 14,
    }),
    []
  );

  const externalFilter = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    if (!q) return null;
    return (row: GridRow<Conversation>) => {
      const c = row.data;
      return c.sender.toLowerCase().includes(q) || c.subject.toLowerCase().includes(q) || c.preview.toLowerCase().includes(q);
    };
  }, [deferredQuery]);

  const openConvId = open?.convId;
  const openMsgId = open?.msgId ?? null;
  const getListRowClass = useCallback((row: GridRow<Conversation>): string | undefined => {
    if (row.kind === 'group' || !row.data) return undefined;
    return [row.data.unread > 0 ? 'mail-unread' : '', openConvId === row.data.id ? 'mail-current' : ''].filter(Boolean).join(' ') || undefined;
  }, [openConvId]);
  const getFolderRowClass = useCallback((row: GridRow<FolderRow>): string | undefined =>
    [row.data.unread > 0 ? 'mail-unread' : '', row.id === folderId ? 'mail-active' : ''].filter(Boolean).join(' ') || undefined, [folderId]);

  const pickFolder = useCallback((row: GridRow<FolderRow>) => { if (row.kind !== 'group') setFolderId(String(row.id)); }, []);
  const pickFolderOnEnter = useCallback(({ row, event }: CellKeyEventParams<FolderRow>) => {
    // Enter picks the folder, as a click does. F2 renames it.
    if (event.key !== 'Enter' || event.altKey || row.kind === 'group') return;
    event.preventDefault();
    setFolderId(String(row.id));
  }, []);
  const onFolderRenamed = useCallback((changes: CellMutation[]) => {
    const renamed = changes.filter((c) => c.colKey === 'name');
    if (renamed.length > 0) setNames((n) => ({ ...n, ...Object.fromEntries(renamed.map((c) => [String(c.rowId), String(c.after)])) }));
  }, []);
  const openRow = useCallback((row: GridRow<Conversation>) => {
    if (row.kind === 'group' || row.kind === 'detail' || !row.data) return;
    actions.current.openConversation(row.data);
  }, []);
  const openOnEnter = useCallback(({ row, event }: CellKeyEventParams<Conversation>) => {
    if (event.key !== 'Enter' || event.altKey || event.ctrlKey || event.metaKey) return;
    if (row.kind === 'group' || row.kind === 'detail' || !row.data) return;
    event.preventDefault();
    actions.current.openConversation(row.data);
  }, []);
  const onSelectionChange = useCallback((ids: RowId[]) => {
    selectedIds.current = ids;
    setSelectedCount(ids.length);
  }, []);
  const getListRowHeight = useCallback((row: GridRow<Conversation>) => (row.kind === 'group' ? 30 : undefined), []);
  const renderThread = useCallback((row: GridRow<Conversation>) => <ThreadList conv={row.data} now={store.now} openId={openMsgId} actions={actions} />, [store, openMsgId]);
  const getFolderId = useCallback((f: FolderRow) => f.id, []);
  const getConvId = useCallback((c: Conversation) => c.id, []);
  const onFolderReady = useCallback((api: CobaltGridApi<FolderRow>) => { folderApi.current = api; }, []);
  const onListReady = useCallback((api: CobaltGridApi<Conversation>) => { listApi.current = api; }, []);

  /** Messages dropped on a folder, on any part of its row, move into it. Only their ids are read, since the rows come from the list grid. */
  const onFolderReceived = useCallback(
    ({ rows, targetRowId }: RowsReceivedParams<FolderRow>) => {
      if (targetRowId === null) return false;
      // Let the drag finish before the dragged rows leave the list
      window.setTimeout(() => moveTo(rows.map((r) => String(r.id)), String(targetRowId)), 0);
      return [];
    },
    [moveTo]
  );

  const sortBy = (key: SortKey): void => {
    const cur = sort[0];
    const spec = SORTS.find((s) => s.key === key)!;
    setSort([{ colKey: key, direction: cur?.colKey === key ? (cur.direction === 'asc' ? 'desc' : 'asc') : spec.first }]);
  };

  const conv = open ? store.getConversation(open.convId) : undefined;
  const msg = conv?.messages.find((m) => m.id === open?.msgId);
  const unreadHere = store.unreadIn(folderId);
  const each = (fn: (c: Conversation) => void): void => {
    for (const id of selectedIds.current) {
      const c = store.getConversation(String(id));
      if (c) fn(c);
    }
  };

  return (
    <div className="demo-card mail-demo">
      <style>{MAIL_CSS}</style>
      <div className="demo-header">
        <div>
          <h2>Mail</h2>
          <p>
            A folder tree, a message list and a reading pane. The message list groups 50,000 synthesised messages by date, with a row for each
            conversation. Drag rows onto a folder to move them.
          </p>
        </div>
        <div className="pill-row">
          <span className="pill">{store.folders.length} folders</span>
          <span className="pill">{(50_000).toLocaleString('en-GB')} messages</span>
        </div>
      </div>

      <div className="mail-frame">
        <section className="mail-folders" aria-label="Folders">
          <div className="mail-pane-head">
            <h3>Folders</h3>
            <span className="mail-sub">Double click or F2 to rename, drag to nest</span>
          </div>
          <div className="mail-grid">
            {/* snippet:start */}
            <Grid<FolderRow>
              theme="obsidian"
              rows={folderRows}
              columns={folderColumns}
              getRowId={getFolderId}
              hideHeader
              treeData={TREE}
              renderCell={renderFolderCell}
              getRowClass={getFolderRowClass}
              enableRowDrag
              rowDragEntireRow
              rowDragInto
              rowDragGroup="mail"
              rowDragColumn={{ width: 0 }}
              onRowsReceived={onFolderReceived}
              rowHeight={32}
              onRowClicked={pickFolder}
              onCellKeyDown={pickFolderOnEnter}
              onCellValueChanged={onFolderRenamed}
              onGridReady={onFolderReady}
              showToolbar={false}
              showStatusBar={false}
              enableColumnMenu={false}
              enableCharts={false}
              height="100%"
            />
            {/* snippet:end */}
          </div>
        </section>

        <section className="mail-list" aria-label="Messages">
          <div className="mail-pane-head">
            <div style={{ display: 'flex', width: '100%', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
              <h3>{names[folderId]}</h3>
              <span className="mail-sub">
                {store.countIn(folderId).toLocaleString('en-GB')} conversations, {unreadHere.toLocaleString('en-GB')} unread
              </span>
            </div>
            <div className="mail-tools">
              <input className="mail-search" type="search" aria-label="Search this folder" placeholder="Search this folder" value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
            <div className="mail-tools" role="group" aria-label="Sort and select">
              <span className="mail-sub">Sort</span>
              {SORTS.map((s) => (
                <button key={s.key} type="button" className="mail-btn" aria-pressed={sort[0]?.colKey === s.key} onClick={() => sortBy(s.key)}>
                  {s.label}
                  {sort[0]?.colKey === s.key ? (sort[0].direction === 'asc' ? ' up' : ' down') : ''}
                </button>
              ))}
              <span style={{ flex: 1 }} />
              {selectedCount === 0 ? (
                <button type="button" className="mail-btn" onClick={() => listApi.current?.engine.selectAllRows(true)}>
                  Select all
                </button>
              ) : (
                <>
                  <span className="mail-sub">{selectedCount.toLocaleString('en-GB')} selected</span>
                  <button type="button" className="mail-btn" onClick={() => each((c) => actions.current.toggleRead(c))}>
                    Read or unread
                  </button>
                  <button type="button" className="mail-btn" onClick={() => actions.current.remove(selectedIds.current.map(String))}>
                    Delete
                  </button>
                  <button type="button" className="mail-btn" onClick={() => listApi.current?.engine.setSelectedRowIds([])}>
                    Clear
                  </button>
                </>
              )}
            </div>
          </div>
          <div className="mail-grid">
            {/* snippet:start */}
            <Grid<Conversation>
              key={folderId}
              theme="obsidian"
              rows={rows}
              columns={listColumns}
              getRowId={getConvId}
              hideHeader
              rowHeight={62}
              getRowHeight={getListRowHeight}
              grouping={GROUPING}
              stickyGroupRows
              renderGroupRow={renderGroupRow}
              renderCell={renderMessageCell}
              getRowClass={getListRowClass}
              masterDetail={masterDetail}
              renderDetailRow={renderThread}
              sortModel={sort}
              onSortModelChange={setSort}
              externalFilter={externalFilter}
              enableRowSelection
              onSelectedRowIdsChange={onSelectionChange}
              enableRowDrag
              rowDragEntireRow
              rowDragMultiple
              rowDragGroup="mail"
              rowDragColumn={{ width: 0 }}
              canRowDrop={() => false}
              swipeActions={swipeActions}
              onRowClicked={openRow}
              onCellKeyDown={openOnEnter}
              onGridReady={onListReady}
              showToolbar={false}
              showStatusBar={false}
              enableColumnMenu={false}
              enableCharts={false}
              height="100%"
            />
            {/* snippet:end */}
          </div>
        </section>

        <section className="mail-reading" aria-label="Reading pane" tabIndex={0}>
          <div className="mail-sr" role="status" aria-live="polite">
            {msg ? `Opened ${msg.subject}, from ${msg.from}` : ''}
          </div>
          <ReadingPane conv={conv} msg={msg} actions={actions} now={store.now} />
        </section>
      </div>
    </div>
  );
};
