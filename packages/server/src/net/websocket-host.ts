import {
  parseClientMessage,
  type ClientMessage,
  type ServerMessage,
  type ServerTransportHost,
  type ServerTransportPeer,
} from "@fps/net";
import { WebSocket, WebSocketServer } from "ws";

class WebSocketPeer implements ServerTransportPeer {
  readonly #messageListeners = new Set<(message: ClientMessage) => void>();
  readonly #closeListeners = new Set<() => void>();

  constructor(readonly socket: WebSocket) {
    socket.on("message", (data) => {
      try {
        const message = parseClientMessage(data.toString());
        for (const listener of this.#messageListeners) listener(message);
      } catch (error) {
        this.send({
          type: "error",
          code: "invalid_message",
          message: error instanceof Error ? error.message : "Invalid message",
        });
      }
    });
    socket.on("close", () => {
      for (const listener of this.#closeListeners) listener();
    });
  }

  send(message: ServerMessage): void {
    if (this.socket.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  onMessage(listener: (message: ClientMessage) => void): () => void {
    this.#messageListeners.add(listener);
    return () => this.#messageListeners.delete(listener);
  }

  onClose(listener: () => void): () => void {
    this.#closeListeners.add(listener);
    return () => this.#closeListeners.delete(listener);
  }

  close(): void {
    this.socket.close();
  }
}

export class WebSocketServerHost implements ServerTransportHost {
  readonly #server: WebSocketServer;
  readonly #connectionListeners = new Set<(peer: ServerTransportPeer) => void>();

  constructor(options: { host: string; port: number }) {
    this.#server = new WebSocketServer(options);
    this.#server.on("connection", (socket) => {
      const peer = new WebSocketPeer(socket);
      for (const listener of this.#connectionListeners) listener(peer);
    });
  }

  onConnection(listener: (peer: ServerTransportPeer) => void): () => void {
    this.#connectionListeners.add(listener);
    return () => this.#connectionListeners.delete(listener);
  }

  close(): Promise<void> {
    for (const client of this.#server.clients) client.close();
    return new Promise((resolve, reject) => {
      this.#server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}
