import type { ClientMessage, ServerMessage } from "./messages";

export type ConnectionState = "closed" | "connecting" | "open";

export interface ClientTransport {
  readonly state: ConnectionState;
  connect(url: string): Promise<void>;
  send(message: ClientMessage): void;
  onMessage(listener: (message: ServerMessage) => void): () => void;
  onStateChange(listener: (state: ConnectionState) => void): () => void;
  close(): void;
}

export interface ServerTransportPeer {
  send(message: ServerMessage): void;
  onMessage(listener: (message: ClientMessage) => void): () => void;
  onClose(listener: () => void): () => void;
  close(): void;
}

export interface ServerTransportHost {
  onConnection(listener: (peer: ServerTransportPeer) => void): () => void;
  close(): Promise<void>;
}
