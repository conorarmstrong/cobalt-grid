import type { GridToolDefinition, GridToolName } from '@cobalt-grid/core';

/** A tool call a model made. `arguments` is an object, or the JSON text of one. */
export interface ChatToolCall {
  id: string;
  name: string;
  arguments?: unknown;
}

/** One message of the conversation `onAsk` gets. `tool` messages answer a tool call of the message before them. */
export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  /** On an `assistant` message: the tools it asked for */
  toolCalls?: ChatToolCall[];
  /** On a `tool` message: the call it answers */
  toolCallId?: string;
  /** On a `tool` message: the tool that ran */
  name?: string;
}

/** What `onAsk` returns: text for the user, tool calls for the grid, or both. */
export interface ChatReply {
  content?: string;
  toolCalls?: Array<{ id?: string; name: string; arguments?: unknown }>;
}

/** The `chat` prop: a side panel chat that drives the grid through your own model. */
export interface ChatOptions {
  /**
   * Your model. It gets the whole conversation, starting with a system message that holds the grid's schema, and
   * the tools it may call. Send them to your own endpoint and return what it answers. The grid holds no key.
   */
  onAsk: (messages: ChatMessage[], tools: GridToolDefinition[]) => ChatReply | Promise<ChatReply>;
  /** Replaces the instructions at the top of the system message. The schema is still added. */
  systemPrompt?: string;
  /** Names the assistant in the audit log. Default `'chat assistant'`. */
  actorLabel?: string;
  /** Limits the tools. Default: all that can work. */
  allow?: GridToolName[];
  /** How many times one question may call tools and ask again. Default 4. */
  maxToolRounds?: number;
  /** The most rows the assistant may select at once. Default 1000. */
  maxSelect?: number;
}
