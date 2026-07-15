import {
  parseServerMessage,
  type ClientMessage,
  type ClientTransport,
  type ConnectionState,
  type ServerMessage,
} from "@fps/net";

export class WebSocketTransport implements ClientTransport {
  #socket: WebSocket | undefined;
  #state: ConnectionState = "closed";
  readonly #messageListeners = new Set<(message: ServerMessage) => void>();
  readonly #stateListeners = new Set<(state: ConnectionState) => void>();

  get state(): ConnectionState {
    return this.#state;
  }

  connect(url: string): Promise<void> {
    if (this.#state !== "closed") throw new Error("Transport is already active");
    this.#setState("connecting");
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(url);
      this.#socket = socket;
      socket.addEventListener("open", () => {
        this.#setState("open");
        resolve();
      });
      socket.addEventListener("message", (event) => {
        try {
          const message = parseServerMessage(String(event.data));
          for (const listener of this.#messageListeners) listener(message);
        } catch (error) {
          console.error("Rejected server message", error);
        }
      });
      socket.addEventListener("close", () => this.#setState("closed"));
      socket.addEventListener("error", () => {
        if (this.#state === "connecting") reject(new Error(`Could not connect to ${url}`));
      });
    });
  }

  send(message: ClientMessage): void {
    if (this.#socket?.readyState !== WebSocket.OPEN) return;
    this.#socket.send(JSON.stringify(message));
  }

  onMessage(listener: (message: ServerMessage) => void): () => void {
    this.#messageListeners.add(listener);
    return () => this.#messageListeners.delete(listener);
  }

  onStateChange(listener: (state: ConnectionState) => void): () => void {
    this.#stateListeners.add(listener);
    return () => this.#stateListeners.delete(listener);
  }

  close(): void {
    this.#socket?.close();
    this.#socket = undefined;
    this.#setState("closed");
  }

  #setState(state: ConnectionState): void {
    if (this.#state === state) return;
    this.#state = state;
    for (const listener of this.#stateListeners) listener(state);
  }
}
