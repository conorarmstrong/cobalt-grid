/**
 * Synthesised mailbox for the mail demo. Everything is generated from a fixed seed, so the same
 * mailbox appears on every load: 20 folders in a tree and 50,000 messages in conversations of one to six.
 * Names are made up and every address is on an example domain. Dates are spread over the last six months,
 * counted back from the moment the page loads.
 */

export type FolderKind = 'work' | 'news' | 'receipt' | 'personal' | 'spam';

export interface FolderRow {
  id: string;
  parentId: string | null;
  name: string;
  /** Unread messages in this folder. Kept in step with the messages by the store. */
  unread: number;
}

export interface Message {
  id: string;
  from: string;
  address: string;
  subject: string;
  preview: string;
  ts: number;
  size: number;
  read: boolean;
  flagged: boolean;
  attachment: string | null;
  seed: number;
}

/** One conversation: the row the message list shows. */
export interface Conversation {
  id: string;
  folderId: string;
  messages: Message[];
  /** Newest message time, the time the list sorts and groups by */
  ts: number;
  sender: string;
  subject: string;
  preview: string;
  count: number;
  unread: number;
  flagged: boolean;
  attachment: boolean;
  size: number;
  bucket: string;
}

export const BUCKETS = ['Today', 'Yesterday', 'Earlier this week', 'Last week', 'Earlier this month', 'Older'] as const;
export const ME = { name: 'Jordan Reyes', address: 'jordan.reyes@example.com' };
export const TOTAL_MESSAGES = 50_000;
export const DELETED_FOLDER = 'deleted';

interface FolderSpec {
  id: string;
  parentId: string | null;
  name: string;
  kind: FolderKind;
  /** Share of all conversations */
  weight: number;
  /** Read state: 'mine' folders hold only read mail */
  mine?: boolean;
  single?: boolean;
}

const FOLDER_SPECS: FolderSpec[] = [
  { id: 'inbox', parentId: null, name: 'Inbox', kind: 'work', weight: 26 },
  { id: 'projects', parentId: 'inbox', name: 'Projects', kind: 'work', weight: 6 },
  { id: 'atlas', parentId: 'projects', name: 'Atlas', kind: 'work', weight: 5 },
  { id: 'harbour', parentId: 'projects', name: 'Harbour', kind: 'work', weight: 4 },
  { id: 'lantern', parentId: 'projects', name: 'Lantern', kind: 'work', weight: 3 },
  { id: 'team', parentId: 'inbox', name: 'Team', kind: 'work', weight: 6 },
  { id: 'receipts', parentId: 'inbox', name: 'Receipts', kind: 'receipt', weight: 6 },
  { id: 'newsletters', parentId: 'inbox', name: 'Newsletters', kind: 'news', weight: 9 },
  { id: 'drafts', parentId: null, name: 'Drafts', kind: 'work', weight: 1, mine: true, single: true },
  { id: 'sent', parentId: null, name: 'Sent', kind: 'work', weight: 9, mine: true },
  { id: 'archive', parentId: null, name: 'Archive', kind: 'work', weight: 6, mine: true },
  { id: 'archive-2025', parentId: 'archive', name: '2025', kind: 'work', weight: 4, mine: true },
  { id: 'archive-2026', parentId: 'archive', name: '2026', kind: 'work', weight: 4, mine: true },
  { id: 'personal', parentId: null, name: 'Personal', kind: 'personal', weight: 3 },
  { id: 'travel', parentId: 'personal', name: 'Travel', kind: 'personal', weight: 3 },
  { id: 'family', parentId: 'personal', name: 'Family', kind: 'personal', weight: 3 },
  { id: 'finance', parentId: 'personal', name: 'Finance', kind: 'receipt', weight: 3 },
  { id: 'notes', parentId: null, name: 'Notes', kind: 'personal', weight: 1, mine: true },
  { id: 'junk', parentId: null, name: 'Junk', kind: 'spam', weight: 3 },
  { id: DELETED_FOLDER, parentId: null, name: 'Deleted', kind: 'work', weight: 3, mine: true },
];

const FIRST = ['Amara', 'Bruno', 'Camille', 'Dmitri', 'Elena', 'Farid', 'Greta', 'Hana', 'Ivo', 'Jonas', 'Kavya', 'Lena', 'Mateo', 'Nadia', 'Oskar', 'Priya', 'Quinn', 'Rosa', 'Soren', 'Tamsin', 'Uma', 'Viktor', 'Wen', 'Xavier', 'Yara', 'Zane', 'Aiden', 'Bea', 'Cyrus', 'Dara', 'Esme', 'Felix', 'Gwen', 'Hugo', 'Iris', 'Jules', 'Kofi', 'Lucia', 'Milo', 'Noor'];
const LAST = ['Adeyemi', 'Bianchi', 'Castillo', 'Dvorak', 'Eriksen', 'Fontaine', 'Garcia', 'Haddad', 'Ito', 'Jansen', 'Kowalski', 'Lindqvist', 'Moreau', 'Nakamura', 'Okafor', 'Petrov', 'Quispe', 'Rossi', 'Silva', 'Tanaka', 'Ueda', 'Varga', 'Weber', 'Xu', 'Yilmaz', 'Zielinski', 'Alvarez', 'Brandt', 'Chaudhry', 'Delgado', 'Ellis', 'Fischer', 'Gupta', 'Hoang', 'Ivanova', 'Johansson', 'Khan', 'Laurent', 'Murphy', 'Novak'];
const DOMAINS = ['example.com', 'example.org', 'example.net', 'mail.example.com', 'team.example.org'];
const NEWS_SENDERS = ['Weekly Digest', 'Product Updates', 'The Ledger Review', 'Field Notes', 'Release Radar', 'Design Dispatch', 'Data Brief', 'Morning Roundup'];
const SHOP_SENDERS = ['Orders', 'Billing', 'Accounts', 'Subscriptions', 'Bookings', 'Statements'];
const SPAM_SENDERS = ['Prize Desk', 'Account Notice', 'Rewards Team', 'Quick Loans', 'Parcel Update'];

const SUBJECTS: Record<FolderKind, string[]> = {
  work: ['Quarterly planning notes', 'Design review follow-up', 'Release checklist', 'Budget forecast', 'Onboarding schedule', 'Customer feedback summary', 'Vendor contract draft', 'Sprint retrospective', 'Roadmap questions', 'Meeting moved to Thursday', 'Access request', 'Incident review', 'Hiring panel availability', 'Workshop agenda', 'Updated timeline', 'Security training reminder', 'Office move logistics', 'Reading list for the offsite', 'Status update', 'Draft proposal for review'],
  news: ['Issue 142: what changed this month', 'Five things we learned from the latest release', 'Your weekly summary', 'New in the library', 'A closer look at row virtualisation', 'Notes from the community call', 'Tips for faster dashboards', 'The month in review', 'What is coming next quarter', 'Reader questions answered'],
  receipt: ['Your receipt', 'Order has shipped', 'Payment received', 'Your statement is ready', 'Subscription renewed', 'Booking confirmation', 'Invoice available', 'Refund processed', 'Delivery update'],
  personal: ['Weekend plans', 'Photos from the trip', 'Birthday dinner', 'Recipe you asked about', 'Flight details', 'Hotel confirmation', 'Can you pick up the keys', 'Holiday ideas', 'Family reunion dates', 'Moving boxes'],
  spam: ['You have been selected', 'Final notice about your account', 'Claim your reward today', 'Limited offer inside', 'Your parcel is waiting', 'Urgent: verify your details'],
};

const SENTENCES = [
  'Thanks for sending this over.', 'I have had a look and added a few comments.', 'Can we talk through the open items on Thursday?', 'The numbers match what we saw last week.', 'I will pull the latest figures together before the call.', 'Let me know if the timing still works for you.', 'There is one risk worth flagging before we commit.', 'The draft is attached, and nothing in it is final.', 'I have asked the team to confirm the dates.', 'We should agree an owner for each action.', 'It looks fine to me, with two small changes.', 'Please reply by the end of the week.', 'I have moved the review to the afternoon.', 'No rush on this, but it would help to have it soon.', 'The earlier version had a typo in the totals.', 'I will check with finance and get back to you.', 'Everything else on the list is done.', 'This is the summary I promised.', 'A short note on what changed since the last release.', 'Happy to walk through it if that is easier.',
];
const SIGNOFFS = ['Thanks', 'Best', 'Regards', 'Cheers', 'Speak soon'];
const ATTACHMENTS = ['quarterly-summary.pdf', 'design-notes.docx', 'timeline.xlsx', 'agenda.pdf', 'budget.xlsx', 'screenshots.png', 'photos.zip', 'contract-draft.docx', 'invoice.pdf'];

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ascii = (s: string): string => s.toLowerCase().replace(/[^a-z]/g, '');

interface Person {
  name: string;
  address: string;
}

function makePeople(rand: () => number, count: number): Person[] {
  const out: Person[] = [];
  for (let i = 0; i < count; i++) {
    const first = FIRST[Math.floor(rand() * FIRST.length)];
    const last = LAST[Math.floor(rand() * LAST.length)];
    const domain = DOMAINS[Math.floor(rand() * DOMAINS.length)];
    out.push({ name: `${first} ${last}`, address: `${ascii(first)}.${ascii(last)}@${domain}` });
  }
  return out;
}

const pick = <T>(rand: () => number, list: readonly T[]): T => list[Math.floor(rand() * list.length)];

/** Start of the local day, and of the calendar week (Monday), for the date groups */
function startOfDay(t: number): number {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function bucketOf(ts: number, now: number): string {
  const today = startOfDay(now);
  const day = 86_400_000;
  if (ts >= today) return 'Today';
  if (ts >= today - day) return 'Yesterday';
  const weekday = (new Date(now).getDay() + 6) % 7;
  const weekStart = today - weekday * day;
  if (ts >= weekStart) return 'Earlier this week';
  if (ts >= weekStart - 7 * day) return 'Last week';
  const monthStart = new Date(now);
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);
  if (ts >= monthStart.getTime()) return 'Earlier this month';
  return 'Older';
}

export function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** A short date for the list: the time today, the weekday this week, else day and month */
export function formatListDate(ts: number, now: number): string {
  const d = new Date(ts);
  const bucket = bucketOf(ts, now);
  if (bucket === 'Today') return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  if (bucket === 'Yesterday' || bucket === 'Earlier this week') return d.toLocaleDateString('en-GB', { weekday: 'short' });
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

export function formatFullDate(ts: number): string {
  return new Date(ts).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** The text of a message, made from its own seed so it is the same each time it is opened */
export function bodyFor(msg: Message): string[] {
  const rand = mulberry32(msg.seed);
  const first = msg.from.split(' ')[0];
  const paragraphs = [`Hi Jordan,`];
  const count = 2 + Math.floor(rand() * 2);
  for (let p = 0; p < count; p++) {
    const sentences = 2 + Math.floor(rand() * 3);
    const out: string[] = [];
    for (let s = 0; s < sentences; s++) out.push(pick(rand, SENTENCES));
    paragraphs.push(out.join(' '));
  }
  paragraphs.push(`${pick(rand, SIGNOFFS)},\n${first}`);
  return paragraphs;
}

export interface MailStore {
  readonly folders: FolderRow[];
  readonly now: number;
  /** Conversations in a folder, as a fresh array */
  conversationsIn(folderId: string): Conversation[];
  countIn(folderId: string): number;
  getConversation(id: string): Conversation | undefined;
  /** Unread messages in a folder, counted over its own conversations */
  unreadIn(folderId: string): number;
  /** Mark one message read or unread. Returns the folders whose count changed. */
  setMessageRead(conv: Conversation, msg: Message, read: boolean): string[];
  setConversationRead(conv: Conversation, read: boolean): string[];
  toggleFlag(conv: Conversation): void;
  /** Move conversations to a folder. Returns the folders whose count changed. */
  moveTo(ids: string[], folderId: string): string[];
  /** Move to Deleted, or remove for good from Deleted */
  remove(ids: string[]): string[];
}

function summarise(conv: Conversation, now: number): void {
  const last = conv.messages[conv.messages.length - 1];
  conv.ts = last.ts;
  conv.sender = last.from;
  conv.subject = conv.messages[0].subject;
  conv.preview = last.preview;
  conv.count = conv.messages.length;
  conv.unread = conv.messages.reduce((n, m) => n + (m.read ? 0 : 1), 0);
  conv.flagged = conv.messages.some((m) => m.flagged);
  conv.attachment = conv.messages.some((m) => m.attachment !== null);
  conv.size = conv.messages.reduce((n, m) => n + m.size, 0);
  conv.bucket = bucketOf(conv.ts, now);
}

export function createMailStore(total = TOTAL_MESSAGES): MailStore {
  const now = Date.now();
  const rand = mulberry32(20_260_101);
  const people = makePeople(rand, 140);
  const me: Person = { name: ME.name, address: ME.address };

  const folders: FolderRow[] = FOLDER_SPECS.map((f) => ({ id: f.id, parentId: f.parentId, name: f.name, unread: 0 }));
  const cumulative: number[] = [];
  let sum = 0;
  for (const f of FOLDER_SPECS) {
    sum += f.weight;
    cumulative.push(sum);
  }

  const byFolder = new Map<string, Conversation[]>(FOLDER_SPECS.map((f) => [f.id, []]));
  const byId = new Map<string, Conversation>();
  const unread = new Map<string, number>(FOLDER_SPECS.map((f) => [f.id, 0]));
  let made = 0;
  let convNo = 0;

  while (made < total) {
    const roll = rand() * sum;
    const spec = FOLDER_SPECS[cumulative.findIndex((c) => roll < c)];
    let length = spec.single ? 1 : [1, 1, 1, 2, 2, 3, 3, 4, 5, 6][Math.floor(rand() * 10)];
    length = Math.min(length, total - made);

    const kind = spec.kind;
    const circle: Person[] = [];
    if (kind === 'news') circle.push({ name: pick(rand, NEWS_SENDERS), address: 'news@example.org' });
    else if (kind === 'receipt') circle.push({ name: pick(rand, SHOP_SENDERS), address: 'service@example.com' });
    else if (kind === 'spam') circle.push({ name: pick(rand, SPAM_SENDERS), address: 'offers@example.net' });
    else for (let k = 1 + Math.floor(rand() * 3); k > 0; k--) circle.push(pick(rand, people));

    const base = pick(rand, SUBJECTS[kind]);
    const subject = kind === 'receipt' ? `${base} #${10_000 + Math.floor(rand() * 89_999)}` : base;
    const days = Math.floor(183 * Math.pow(rand(), 1.15));
    let ts = startOfDay(now) - days * 86_400_000 + (days === 0 ? Math.floor(rand() * (now - startOfDay(now))) : (7 + Math.floor(rand() * 13)) * 3_600_000 + Math.floor(rand() * 3_600_000));
    ts = Math.min(ts, now - 60_000);

    const conv: Conversation = {
      id: `c${++convNo}`, folderId: spec.id, messages: [], ts: 0, sender: '', subject: '', preview: '', count: 0, unread: 0, flagged: false, attachment: false, size: 0, bucket: '',
    };
    for (let i = 0; i < length; i++) {
      const mine = spec.id === 'drafts' || (spec.id === 'sent' && i % 2 === 0);
      const who = mine ? me : circle[Math.floor(rand() * circle.length)];
      const seed = Math.floor(rand() * 4_000_000_000);
      const text = pick(rand, SENTENCES) + ' ' + pick(rand, SENTENCES);
      const hasFile = kind !== 'spam' && rand() < 0.2;
      const age = days;
      const chance = spec.mine ? 0 : kind === 'spam' ? 0.8 : age < 3 ? 0.55 : age < 14 ? 0.35 : age < 60 ? 0.12 : 0.03;
      conv.messages.push({
        id: `m${made + i + 1}`,
        from: who.name,
        address: who.address,
        subject: i === 0 ? subject : `Re: ${subject}`,
        preview: text.length > 118 ? `${text.slice(0, 117)}...` : text,
        ts,
        size: 1500 + Math.floor(rand() * rand() * 60_000) + (hasFile ? 80_000 + Math.floor(rand() * 4_000_000) : 0),
        read: rand() >= chance,
        flagged: rand() < 0.04,
        attachment: hasFile ? pick(rand, ATTACHMENTS) : null,
        seed,
      });
      const room = Math.max(60_000, (now - 60_000 - ts) / length);
      ts = Math.min(now - 30_000, ts + Math.min(600_000 + Math.floor(-Math.log(1 - rand()) * 14_400_000), Math.floor(room * (0.3 + 0.7 * rand()))));
    }
    made += length;
    summarise(conv, now);
    byFolder.get(spec.id)!.push(conv);
    byId.set(conv.id, conv);
    unread.set(spec.id, unread.get(spec.id)! + conv.unread);
  }
  for (const f of folders) f.unread = unread.get(f.id) ?? 0;

  const touched = (...ids: string[]): string[] => Array.from(new Set(ids));
  const bump = (folderId: string, by: number): void => {
    unread.set(folderId, (unread.get(folderId) ?? 0) + by);
  };

  const store: MailStore = {
    folders,
    now,
    conversationsIn: (folderId) => (byFolder.get(folderId) ?? []).slice(),
    countIn: (folderId) => byFolder.get(folderId)?.length ?? 0,
    getConversation: (id) => byId.get(id),
    unreadIn: (folderId) => unread.get(folderId) ?? 0,
    setMessageRead(conv, msg, read) {
      if (msg.read === read) return [];
      msg.read = read;
      conv.unread += read ? -1 : 1;
      bump(conv.folderId, read ? -1 : 1);
      return touched(conv.folderId);
    },
    setConversationRead(conv, read) {
      const changed = conv.messages.filter((m) => m.read !== read).length;
      if (changed === 0) return [];
      for (const m of conv.messages) m.read = read;
      conv.unread = read ? 0 : conv.messages.length;
      bump(conv.folderId, read ? -changed : changed);
      return touched(conv.folderId);
    },
    toggleFlag(conv) {
      const next = !conv.flagged;
      for (const m of conv.messages) m.flagged = next && m === conv.messages[conv.messages.length - 1];
      conv.flagged = next;
    },
    moveTo(ids, folderId) {
      const target = byFolder.get(folderId);
      if (!target) return [];
      const changed = new Set<string>();
      // The conversations leaving each folder are taken out in one pass over it, not with a splice for each
      const leaving = new Map<string, Set<Conversation>>();
      for (const id of new Set(ids)) {
        const conv = byId.get(id);
        if (!conv || conv.folderId === folderId) continue;
        let set = leaving.get(conv.folderId);
        if (!set) leaving.set(conv.folderId, (set = new Set()));
        set.add(conv);
        bump(conv.folderId, -conv.unread);
        bump(folderId, conv.unread);
        changed.add(conv.folderId).add(folderId);
        conv.folderId = folderId;
        target.push(conv);
      }
      for (const [from, set] of leaving) byFolder.set(from, byFolder.get(from)!.filter((c) => !set.has(c)));
      return [...changed];
    },
    remove(ids) {
      const changed = new Set<string>();
      const toTrash: string[] = [];
      const gone = new Set<Conversation>();
      for (const id of new Set(ids)) {
        const conv = byId.get(id);
        if (!conv) continue;
        if (conv.folderId !== DELETED_FOLDER) {
          toTrash.push(id);
          continue;
        }
        gone.add(conv);
        byId.delete(id);
        bump(DELETED_FOLDER, -conv.unread);
        changed.add(DELETED_FOLDER);
      }
      if (gone.size > 0) byFolder.set(DELETED_FOLDER, byFolder.get(DELETED_FOLDER)!.filter((c) => !gone.has(c)));
      for (const f of store.moveTo(toTrash, DELETED_FOLDER)) changed.add(f);
      return [...changed];
    },
  };
  return store;
}
