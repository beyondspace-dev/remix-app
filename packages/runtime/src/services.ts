import type {
  RemixData,
  RemixFields,
  RemixManagerCommand,
  RemixProjectServices,
  RemixLifecycleContext,
  RemixStorage,
} from "@remixapp/sdk";

function store(prefix: string, signal: AbortSignal): RemixStorage {
  const key = (id: string) => prefix + ":" + id;
  return {
    get(id) {
      const data = localStorage.getItem(key(id));
      return data === null ? undefined : JSON.parse(data);
    },
    has: (id) => localStorage.getItem(key(id)) !== null,
    set(id, value) {
      signal.throwIfAborted();
      localStorage.setItem(key(id), JSON.stringify(value));
    },
    remove(id) {
      signal.throwIfAborted();
      localStorage.removeItem(key(id));
    },
    clear() {
      signal.throwIfAborted();
      for (const name of Object.keys(localStorage))
        if (name.startsWith(key(""))) localStorage.removeItem(name);
    },
  };
}

function audioContext(
  signal: AbortSignal,
  url: (path: string) => string,
): RemixProjectServices["audio"] {
  const sounds = new Map<string, HTMLAudioElement>();
  const fades = new Map<string, () => void>();
  function get(path: string) {
    signal.throwIfAborted();
    if (!sounds.has(path)) sounds.set(path, new Audio(url(path)));
    return sounds.get(path)!;
  }
  function stop(path: string) {
    fades.get(path)?.();
    const sound = sounds.get(path);
    if (!sound) return;
    sound.pause();
    sound.removeAttribute("src");
    sound.load();
    sounds.delete(path);
  }
  const stopAll = () => Array.from(sounds.keys()).forEach(stop);
  signal.addEventListener("abort", stopAll, { once: true });
  async function fade(path: string, target: number, ms: number) {
    if (!Number.isFinite(ms) || ms < 0) throw Error("Invalid duration");
    fades.get(path)?.();
    const sound = get(path);
    if (target) {
      sound.volume = 0;
      await sound.play();
    }
    if (sounds.get(path) !== sound) return;
    const from = sound.volume;
    const start = performance.now();
    await new Promise<void>((resolve) => {
      let timer: number;
      const finish = () => {
        clearInterval(timer);
        fades.delete(path);
        resolve();
      };
      fades.set(path, finish);
      timer = window.setInterval(() => {
        const t = ms === 0 ? 1 : Math.min(1, (performance.now() - start) / ms);
        sound.volume = from + (target - from) * t;
        if (t === 1) {
          finish();
          if (!target) stop(path);
        }
      }, 20);
    });
  }
  return {
    preload(path) {
      get(path).preload = "auto";
    },
    play(path, options = {}) {
      fades.get(path)?.();
      const sound = get(path);
      sound.loop = options.loop ?? false;
      sound.volume = options.volume ?? 1;
      sound.currentTime = 0;
      return sound.play();
    },
    pause(path) {
      sounds.get(path)?.pause();
    },
    resume: (path) => get(path).play(),
    stop,
    stopAll,
    fadeIn: (path, ms) => fade(path, 1, ms),
    fadeOut: (path, ms) => fade(path, 0, ms),
  };
}

export function createProjectServices(
  id: string,
  lifecycle: RemixLifecycleContext,
  url: (path: string) => string,
  send: (data: Record<string, unknown>) => void = () => {},
) {
  const signal = lifecycle.signal;
  const base = "remix:" + encodeURIComponent(id);
  const storage = {
    session: store(base + ":session", signal),
    project: store(base + ":project", signal),
    device: store("remix:device", signal),
  };
  const listeners = new Map<string, Set<() => void>>();
  const commands = new Map<string, RemixManagerCommand>();
  let state: RemixFields = {};
  let serial: string | null = null,
    since: number | null = null,
    ended: number | null = null;
  let sessionRevision = 0;
  const running = new Set<AbortController>();
  let ready = false;
  let dirty = false;
  const snapshot = () => ({
    state,
    sessionId: serial,
    sessionState: session.state,
    sessionRevision,
    capabilities: {
      commands: [...commands].map(([type, { handler, ...spec }]) => ({
        ...spec,
        type,
      })),
    },
  });
  function flush() {
    if (signal.aborted) return;
    dirty = false;
    ready = true;
    send(snapshot());
  }
  function changed() {
    if (ready && !dirty) {
      dirty = true;
      lifecycle.setTimeout(flush, 100);
    }
  }
  function notify(event: string) {
    sessionRevision++;
    for (const controller of running) controller.abort();
    if (ready) flush();
    for (const fn of listeners.get(event) ?? []) {
      try {
        fn();
      } catch (error) {
        console.error("Session listener failed", error);
      }
    }
  }
  const session: RemixProjectServices["session"] = {
    get id() {
      return serial;
    },
    get startedAt() {
      return since;
    },
    get state() {
      return !serial ? "waiting" : ended === null ? "running" : "ended";
    },
    get elapsed() {
      return since === null ? 0 : Math.max(0, (ended ?? Date.now()) - since);
    },
    start(id) {
      signal.throwIfAborted();
      if (!id?.trim() || id.length > 128 || session.state === "running")
        throw Error("Invalid or already running session");
      storage.session.clear();
      serial = id;
      since = Date.now();
      ended = null;
      notify("started");
    },
    end() {
      signal.throwIfAborted();
      if (session.state !== "running") throw Error("No running session");
      ended = Date.now();
      storage.session.clear();
      notify("ended");
    },
    reset() {
      storage.session.clear();
      serial = null;
      since = null;
      ended = null;
      notify("reset");
    },
    on(event, listener) {
      const set = listeners.get(event) ?? new Set();
      set.add(listener);
      listeners.set(event, set);
      return () => {
        set.delete(listener);
      };
    },
  };
  const services: RemixProjectServices = {
    session,
    storage,
    audio: audioContext(signal, url),
    manager: {
      state: {
        set(value) {
          signal.throwIfAborted();
          state = structuredClone(value);
          changed();
        },
        patch(value) {
          signal.throwIfAborted();
          state = { ...state, ...structuredClone(value) };
          changed();
        },
      },
      commands: {
        register(type, options) {
          signal.throwIfAborted();
          if (!/^[a-zA-Z0-9._-]{1,128}$/.test(type) || commands.has(type))
            throw Error("Invalid or duplicate command");
          commands.set(type, options);
          changed();
          return () => {
            if (commands.get(type) === options) {
              commands.delete(type);
              changed();
            }
          };
        },
      },
      events: {
        emit(type, data) {
          signal.throwIfAborted();
          send({ event: { type, data } });
        },
      },
    },
  };
  signal.addEventListener(
    "abort",
    () => {
      listeners.clear();
      commands.clear();
    },
    { once: true },
  );
  storage.session.clear();
  async function execute(
    type: string,
    args: RemixFields,
    expires: number,
    wake: () => Promise<void>,
  ) {
    signal.throwIfAborted();
    const spec = commands.get(type);
    if (!spec) throw Error("Unknown project command");
    const params = spec.parameters ?? {};
    for (const key of Object.keys(args))
      if (!Object.hasOwn(params, key))
        throw Error("Unexpected parameter " + key);
    for (const [key, p] of Object.entries(params)) {
      const v = args[key];
      if (v === undefined && !p.required) continue;
      if (
        v === undefined ||
        (p.required && v === "") ||
        (p.type === "integer"
          ? !Number.isInteger(v)
          : p.type !== "json" && typeof v !== p.type) ||
        (typeof v === "number" &&
          (!Number.isFinite(v) ||
            v < (p.min ?? -Infinity) ||
            v > (p.max ?? Infinity)))
      )
        throw Error("Invalid parameter " + key);
    }
    const controller = new AbortController();
    running.add(controller);
    const abort = () => controller.abort();
    signal.addEventListener("abort", abort, { once: true });
    const remaining = () =>
      Math.min(expires - Date.now(), spec.timeout ?? 5000);
    const timer = globalThis.setTimeout(abort, Math.max(0, remaining()));
    try {
      const task = async () => {
        if (document.hidden && spec.execution === "wake-and-run") await wake();
        if (
          document.hidden &&
          (!spec.execution || spec.execution === "require-active")
        )
          throw Error("Project inactive");
        while (document.hidden && !controller.signal.aborted)
          await new Promise((r) => setTimeout(r, 50));
        controller.signal.throwIfAborted();
        if (remaining() <= 0) throw Error("Command expired");
        return spec.handler(args, controller.signal);
      };
      return await Promise.race([
        task(),
        new Promise<never>((_, reject) =>
          controller.signal.addEventListener(
            "abort",
            () => reject(Error("Command interrupted")),
            { once: true },
          ),
        ),
      ]);
    } finally {
      running.delete(controller);
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
    }
  }
  return {
    services,
    flush,
    execute,
    get sessionRevision() {
      return sessionRevision;
    },
  };
}
