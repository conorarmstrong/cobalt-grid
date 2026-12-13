import type {
  BlockRequest,
  BlockResponse,
  ChangeEvent,
  ChangesReply,
  Mutation,
  MutationResult,
  PresenceList,
  ResetReply,
  ServerPresence,
  ClientPresence,
  TableInfo,
  ViewportAck,
  ViewportMessage,
} from './protocol.js';
import type { TransportError } from './errors.js';

export interface ChangesOptions {
  /** Long-poll wait in seconds. Default 0. */
  wait?: number;
  limit?: number;
  /** Names this client, so a server that holds a viewport for it sends only what the window needs. */
  clientId?: string;
}

export interface PushHandlers {
  /** The stream is open. */
  onOpen?: () => void;
  onChange: (event: ChangeEvent) => void;
  onReset: (reset: ResetReply) => void;
  /** Another client's presence, pushed by a server with `features.presence`. */
  onPresence?: (presence: ServerPresence) => void;
  onHeartbeat: (seq: number) => void;
  /** The stream closed or failed. The client reconnects from its last applied seq. */
  onClose: (error?: TransportError) => void;
}

export interface PushSubscription {
  close(): void;
}

export interface SubscribeContext {
  clientId: string;
  /** `false` when the server does not hold viewports, so a transport that can leave the client id out does. A WebSocket always sends it. */
  viewport?: boolean;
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
  /** Register, move or clear the viewport. Only with `features.viewport`. */
  setViewport?(message: ViewportMessage): Promise<ViewportAck>;
  /** Everyone else's presence. Only with `features.presence`. */
  getPresence?(clientId: string): Promise<PresenceList>;
  /**
   * Send this client's presence. Resolves with the list from the server, or null when the
   * message went over a socket, which has no reply.
   */
  sendPresence?(presence: ClientPresence): Promise<PresenceList | null>;
  subscribe?(since: number, handlers: PushHandlers, context: SubscribeContext): PushSubscription;
  close?(): void;
}
