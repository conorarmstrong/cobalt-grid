import type {
  BlockRequest,
  BlockResponse,
  ChangeEvent,
  ChangesReply,
  Mutation,
  MutationResult,
  ResetReply,
  TableInfo,
} from './protocol.js';
import type { TransportError } from './errors.js';

export interface ChangesOptions {
  /** Long-poll wait in seconds. Default 0. */
  wait?: number;
  limit?: number;
}

export interface PushHandlers {
  /** The stream is open. */
  onOpen?: () => void;
  onChange: (event: ChangeEvent) => void;
  onReset: (reset: ResetReply) => void;
  onHeartbeat: (seq: number) => void;
  /** The stream closed or failed. The client reconnects from its last applied seq. */
  onClose: (error?: TransportError) => void;
}

export interface PushSubscription {
  close(): void;
}

export interface SubscribeContext {
  clientId: string;
}

/**
 * Carries the protocol messages. Reads, mutations and catch-up always work.
 * A transport that can push changes also has `subscribe`.
 */
export interface Transport {
  getTableInfo(): Promise<TableInfo>;
  getBlock(request: BlockRequest): Promise<BlockResponse>;
  sendMutation(mutation: Mutation): Promise<MutationResult>;
  getChanges(since: number, options?: ChangesOptions): Promise<ChangesReply | ResetReply>;
  subscribe?(since: number, handlers: PushHandlers, context: SubscribeContext): PushSubscription;
  close?(): void;
}
