export type RemixData =
  null | string | number | boolean | RemixData[] | { [key: string]: RemixData };
export type RemixFields = Record<string, RemixData>;
export interface RemixManagerParameter {
  type: "string" | "boolean" | "integer" | "number" | "json";
  label?: string;
  required?: boolean;
  min?: number;
  max?: number;
}
export interface RemixManagerCommand {
  label: string;
  parameters?: Record<string, RemixManagerParameter>;
  execution?: "require-active" | "wake-and-run" | "wait-until-active";
  timeout?: number;
  handler(args: RemixFields, signal: AbortSignal): unknown;
}
export interface RemixStorage {
  get<T extends RemixData = RemixData>(key: string): T | undefined;
  has(key: string): boolean;
  set(key: string, value: RemixData): void;
  remove(key: string): void;
  clear(): void;
}
export interface RemixProjectServices {
  manager: {
    state: { set(value: RemixFields): void; patch(value: RemixFields): void };
    commands: {
      register(type: string, options: RemixManagerCommand): () => void;
    };
    events: { emit(type: string, data?: RemixData): void };
  };
  session: {
    readonly id: string | null;
    readonly state: "waiting" | "running" | "ended";
    readonly startedAt: number | null;
    readonly elapsed: number;
    start(id: string): void;
    end(): void;
    reset(): void;
    on(event: "started" | "ended" | "reset", listener: () => void): () => void;
  };
  storage: {
    session: RemixStorage;
    project: RemixStorage;
    device: RemixStorage;
  };
  audio: {
    play(
      path: string,
      options?: { loop?: boolean; volume?: number },
    ): Promise<void>;
    preload(path: string): void;
    pause(path: string): void;
    resume(path: string): Promise<void>;
    stop(path: string): void;
    stopAll(): void;
    fadeIn(path: string, duration: number): Promise<void>;
    fadeOut(path: string, duration: number): Promise<void>;
  };
}
