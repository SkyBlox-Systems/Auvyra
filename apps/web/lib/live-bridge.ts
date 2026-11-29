/**
 * What the Auvyra Live desktop app adds to the desk as `window.auvyraLive`. The page captures and
 * mixes the sound; the app carries it to AzuraCast, because a browser cannot open that connection,
 * and does the other things only a program on the computer can: save a recording, hear a shortcut
 * while another window is in front.
 */
export interface LiveBridgeStatus {
  state: "idle" | "connecting" | "live" | "reconnecting" | "error";
  /** For "error" and "reconnecting": what went wrong, in words a presenter can act on. */
  message?: string;
  /** Kilobytes sent to the station since going live. */
  sentKb?: number;
}

export interface LiveBridgeTarget {
  host: string;
  port: number;
  mount: string;
  username: string;
  password: string;
  /** Shown to listeners as the live DJ. */
  name: string;
  /** Kilobits a second of MP3 sent to the station. */
  bitrate: number;
}

export interface LiveBridgeResult {
  ok: boolean;
  message?: string;
}

export interface LiveBridge {
  version: string;
  /** Opens the connection. Sound sent before this resolves is dropped. */
  start(target: LiveBridgeTarget): Promise<LiveBridgeResult>;
  /** One piece of the WebM recording, in order. */
  send(chunk: ArrayBuffer): void;
  stop(): Promise<void>;
  onStatus(listener: (status: LiveBridgeStatus) => void): () => void;
  /** Tells the station what is playing, so listeners see the track and not just the presenter's name. */
  setTitle?(title: string): Promise<boolean>;
  /** A copy of the show, saved as MP3 in the presenter's Music folder. */
  record?: {
    start(): Promise<LiveBridgeResult>;
    write(chunk: ArrayBuffer): void;
    stop(): Promise<LiveBridgeResult & { file?: string }>;
    reveal(file: string): void;
  };
  /** Back to the app's first screen, to enter another station's address. Refused while on air. */
  changeStation?(): void;
  /** Shortcuts that work while another program is in front. "mic" is the cough button. */
  onHotkey?(listener: (key: "mic") => void): () => void;
}

export const LIVE_BITRATES = [128, 192, 256, 320] as const;

declare global {
  interface Window {
    auvyraLive?: LiveBridge;
  }
}
