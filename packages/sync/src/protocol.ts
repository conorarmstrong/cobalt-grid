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
}

export const PROTOCOL_VERSION = 1;
export const WEBSOCKET_SUBPROTOCOL = 'cobalt-grid.v1';
