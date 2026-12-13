/**
 * Wire types for the live data protocol, version 1. See docs/PROTOCOL.md.
 * Row keys are always strings on the wire.
 */

export type WireScalar = string | number | boolean | null;
export type WireValues = Record<string, WireScalar>;

export type ColumnType = 'text' | 'number' | 'boolean' | 'date';
export type KeyMode = 'client' | 'server' | 'both';

export interface TableColumn {
  key: string;
  type: ColumnType;
  nullable: boolean;
  editable: boolean;
  sortable: boolean;
  filterable: boolean;
  searchable: boolean;
}

export interface TableLimits {
  maxBlockSize: number;
  maxOperations: number;
  maxChanges: number;
  maxWait: number;
}

export interface TableFeatures {
  longPoll: boolean;
  sse: boolean;
  websocket: boolean;
  presence: boolean;
  regex: boolean;
  /** Optional. Absent means false. Server-side grouping. */
  grouping?: boolean;
  /** Optional. Absent means false. Live updates only for the rows in a window the client names. */
  viewport?: boolean;
  /** Optional. Absent means false. Server-side pivot. */
  pivot?: boolean;
  /** Optional. Absent means false. With `pivot`: the server answers `grandTotal` with `pivotGrandTotal`. */
  pivotGrandTotal?: boolean;
  /** Optional. Absent means false. With `pivot`: the server takes pivot `filters`. */
  pivotFilters?: boolean;
  /** Optional. Absent means false. With `pivot`: the server takes pivot `rowSubtotals` and answers `pivotSubtotalLevels`. */
  pivotSubtotals?: boolean;
}

export interface TableInfo {
  type: 'tableInfo';
  protocol: number;
  table: string;
  keyMode: KeyMode;
  seq: number;
  columns: TableColumn[];
  limits: TableLimits;
  features: TableFeatures;
}

export interface WireSortItem {
  colKey: string;
  direction: 'asc' | 'desc';
  nullsPosition?: 'first' | 'last';
}

export interface WireFilter {
  colKey: string;
  operator: string;
  value?: unknown;
  valueTo?: unknown;
  caseSensitive?: boolean;
}

export interface BlockRequest {
  type: 'blockRequest';
  table: string;
  startRow: number;
  endRow: number;
  sortModel: WireSortItem[];
  filters: WireFilter[];
  quickSearch: string;
  groupColumns: string[];
  /** Only with `features.grouping`. The group values on the way down to the level asked for. */
  groupKeys?: WireScalar[];
  /** Only with `features.grouping`. */
  aggregates?: Array<{ colKey: string; fn: 'sum' | 'avg' | 'min' | 'max' | 'count' }>;
  /** Only with `features.pivot`. Then `groupColumns` is empty and the answer is pivoted rows. */
  pivot?: WirePivot;
}

export interface WirePivot {
  rowColumns: string[];
  pivotColumns: string[];
  valueColumns: Array<{ colKey: string; fn: 'sum' | 'avg' | 'min' | 'max' | 'count' }>;
  rowTotals?: boolean;
  sortColumns?: 'asc' | 'desc';
  /** Ask for the grand total row, in `pivotGrandTotal` of the answer. */
  grandTotal?: boolean;
  /** Keep the rows whose label in a text column is one of `values`. `(Blank)` is the empty cell. */
  filters?: Array<{ colKey: string; values: string[] }>;
  /** With two or more `rowColumns`: add a subtotal row for each group of rows, above or below its rows. */
  rowSubtotals?: 'top' | 'bottom';
}

/** A column the server made for a pivot. */
export interface WirePivotColumn {
  key: string;
  title: string;
  groupHeader?: string | string[];
  valueColumn: string;
  fn: string;
  kind: 'value' | 'total';
  pivotValues: WireScalar[];
}

/** The rows a client has on show, for a server with `features.viewport`. */
export interface ViewportWindow {
  startRow: number;
  endRow: number;
  sortModel: WireSortItem[];
  filters: WireFilter[];
  quickSearch: string;
}

/** Sent to register, move or clear the viewport. `window: null` clears it. */
export interface ViewportMessage {
  type: 'viewport';
  table: string;
  clientId: string;
  window: ViewportWindow | null;
  /** Over a WebSocket: a short id the server repeats in its reply, so the client matches replies to messages. */
  requestId?: string;
}

export interface ViewportAck {
  type: 'viewportAck';
  table: string;
  clientId: string;
  /** The `requestId` of the message, when it had one. */
  requestId?: string;
  /** Changes with a `seq` up to this one are never filtered. */
  seq: number;
  window: ViewportWindow | null;
}

export interface WireGroup {
  key: WireScalar;
  count: number;
  aggregates?: Record<string, WireScalar>;
}

export interface WireRow {
  key: string;
  version: number;
  values: WireValues;
}

export interface BlockResponse {
  type: 'blockResponse';
  table: string;
  startRow: number;
  endRow: number;
  totalRows: number;
  seq: number;
  rows: WireRow[];
  /** Set when the request asked for a group level. Then `rows` is empty. */
  groups?: WireGroup[];
  /** Set when the request had `pivot`. Then `rows` is empty. One object for each pivoted row, by column key. */
  pivotRows?: Array<Record<string, WireScalar>>;
  /** Set when the request had `pivot`. The columns the pivoted rows have besides the row columns. */
  pivotColumns?: WirePivotColumn[];
  /** With `pivotRows` and a request for `grandTotal`: the grand total row, by the `key` of each column of `pivotColumns`. */
  pivotGrandTotal?: Record<string, WireScalar>;
  /** With `pivotRows` and a request for `rowSubtotals`: for each pivoted row, `0` or the number of leading row columns its subtotal covers. */
  pivotSubtotalLevels?: number[];
}

export type Operation =
  | {
      op: 'set';
      key: string;
      column: string;
      value: WireScalar;
      before: WireScalar;
      baseVersion: number;
    }
  | {
      op: 'add';
      key: string;
      temporary?: boolean;
      values: WireValues;
      afterKey?: string | null;
    }
  | { op: 'remove'; key: string; baseVersion?: number }
  | { op: 'move'; key: string; afterKey: string | null; baseVersion?: number };

export interface Mutation {
  type: 'mutation';
  table: string;
  clientId: string;
  mutationId: string;
  operations: Operation[];
}

export type OperationErrorCode =
  | 'version_conflict'
  | 'unknown_row'
  | 'validation_failed'
  | 'forbidden'
  | 'bad_request'
  | 'duplicate_key';

export interface OperationResult {
  index: number;
  op: string;
  status: 'applied' | 'rejected';
  key: string;
  tempKey?: string;
  version?: number;
  value?: WireScalar;
  values?: WireValues;
  afterKey?: string | null;
  error?: { code: OperationErrorCode; message: string; column?: string };
  current?: { version: number; values: WireValues };
}

export interface MutationResult {
  type: 'mutationResult';
  table: string;
  clientId: string;
  mutationId: string;
  seq: number | null;
  results: OperationResult[];
}

export type ChangeEntry =
  | { kind: 'update'; key: string; version: number; fields: WireValues }
  | {
      kind: 'add';
      key: string;
      version: number;
      values: WireValues;
      afterKey: string | null;
      tempKey?: string;
    }
  | { kind: 'remove'; key: string }
  | { kind: 'move'; key: string; version: number; afterKey: string | null };

export interface ChangeEvent {
  type: 'change';
  table: string;
  seq: number;
  clientId: string | null;
  mutationId: string | null;
  at?: string;
  entries: ChangeEntry[];
  /**
   * Only for a client with a viewport. True when what the window shows, or the row count, is not what
   * it was when the viewport was set. The client should read the window again.
   */
  shifted?: true;
}

export interface ChangesReply {
  type: 'changes';
  table: string;
  since: number;
  seq: number;
  events: ChangeEvent[];
  hasMore: boolean;
}

export interface ResetReply {
  type: 'reset';
  table: string;
  seq: number;
  reason: 'expired' | 'ahead';
}

export interface Heartbeat {
  type: 'heartbeat';
  seq: number;
}

export interface PresenceCell {
  key: string;
  column: string;
}

/** Sent by a client. `cell` is null when there is no active cell or the client is leaving. */
export interface ClientPresence {
  type: 'presence';
  table: string;
  clientId: string;
  cell: PresenceCell | null;
}

/** Sent by the server. `user` comes from the server's own authentication. */
export interface ServerPresence extends ClientPresence {
  user: { id: string; name: string };
  at: string;
}

export interface PresenceList {
  type: 'presenceList';
  table: string;
  entries: ServerPresence[];
}

export interface SubscribeMessage {
  type: 'subscribe';
  table: string;
  clientId: string;
  since: number;
}

export type ErrorCode =
  | 'bad_request'
  | 'unsupported_version'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'too_large'
  | 'rate_limited'
  | 'internal'
  | 'unavailable';

export interface ErrorMessage {
  type: 'error';
  code: ErrorCode;
  message: string;
  mutationId?: string;
  /** The `requestId` of the `viewport` message this answers, when it had one. */
  requestId?: string;
}

export const PROTOCOL_VERSION = 1;
export const WEBSOCKET_SUBPROTOCOL = 'cobalt-grid.v1';
