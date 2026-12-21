import type {
  RemixAudio,
  RemixAudioUnload,
  RemixPlayOptions,
  RemixPreloadOptions,
  RemixSound,
  RemixSoundEnd,
} from "@remixapp/sdk";
import { quietOnAbort } from "./abort.js";
import { bounded } from "./bounded.js";

const PRELOAD_WARNING_BYTES = 96 * 1024 * 1024;
const SUSPEND_AFTER_MS = 30_000;
const MAX_VOLUME = 4;

interface PreloadedAudio {
  loading: Promise<AudioBuffer>;
  buffer?: AudioBuffer;
  unload: RemixAudioUnload;
  played: boolean;
}

let engine: AudioContext | undefined;
let suspendTimer: ReturnType<typeof setTimeout> | undefined;
const preloaded = new Map<string, PreloadedAudio>();
const active = new Set<Sound>();

/** Forgets preloaded audio. Call it when resource files may have changed. */
export function clearAudioCache(): void {
  preloaded.clear();
}

/** Releases the files that must not outlive the current mount. */
export function releaseMountAudio(): void {
  for (const [url, { unload }] of [...preloaded]) {
    if (unload !== "never") preloaded.delete(url);
  }
}

function releasePlayed(url: string): void {
  const file = preloaded.get(url);
  if (file?.unload !== "afterPlay" || !file.played) return;
  if (![...active].some((sound) => sound.url === url)) preloaded.delete(url);
}

function getEngine(): AudioContext {
  engine ??= new AudioContext();
  return engine;
}

async function startEngine(): Promise<void> {
  const context = getEngine();
  clearTimeout(suspendTimer);
  if (context.state === "running") return;

  try {
    await bounded(context.resume(), 1000, "Audio start");
  } catch {
    throw new DOMException(
      "Audio output did not start. Browsers require a touch or key press first.",
      "NotAllowedError",
    );
  }
}

function suspendWhenIdle(): void {
  clearTimeout(suspendTimer);
  if (active.size > 0) return;
  suspendTimer = setTimeout(() => void engine?.suspend(), SUSPEND_AFTER_MS);
}

async function decode(url: string): Promise<AudioBuffer> {
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await getEngine().decodeAudioData(await response.arrayBuffer());
  } catch (cause) {
    throw new Error(`Could not load audio: ${url}`, { cause });
  }
}

function preloadFile(
  url: string,
  unload: RemixAudioUnload,
): Promise<AudioBuffer> {
  const known = preloaded.get(url);
  if (known) {
    known.unload = unload;
    known.played = false;
    return known.loading;
  }

  const entry: PreloadedAudio = { loading: decode(url), unload, played: false };
  preloaded.set(url, entry);
  entry.loading.then(
    (buffer) => {
      entry.buffer = buffer;
    },
    () => {
      if (preloaded.get(url) === entry) preloaded.delete(url);
    },
  );
  return entry.loading;
}

function warnAboutMemory(): void {
  let bytes = 0;
  for (const { buffer } of preloaded.values()) {
    if (buffer) bytes += buffer.length * buffer.numberOfChannels * 4;
  }
  if (bytes <= PRELOAD_WARNING_BYTES) return;
  const megabytes = Math.round(bytes / 1024 / 1024);
  console.warn(
    `Preloaded audio uses ${megabytes} MB. Play long files without preloading them.`,
  );
}

function assertVolume(volume: number): void {
  if (!(volume >= 0 && volume <= MAX_VOLUME)) {
    throw new RangeError(`Volume must be between 0 and ${MAX_VOLUME}`);
  }
}

function assertDuration(duration: number): void {
  if (!(duration >= 0 && duration < Infinity)) {
    throw new RangeError("Duration must be a non-negative number");
  }
}

class Sound implements RemixSound {
  readonly ended: Promise<RemixSoundEnd>;
  private readonly context = getEngine();
  private readonly gain = this.context.createGain();
  private settle!: (reason: RemixSoundEnd) => void;
  private node: AudioNode | undefined;
  private buffer: AudioBuffer | undefined;
  private element: HTMLAudioElement | undefined;
  private position = 0;
  private startedAt = 0;
  private paused = false;
  closed = false;
  private stopTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    readonly path: string,
    readonly url: string,
    private readonly loop: boolean,
    private readonly onClose: () => void,
  ) {
    this.ended = new Promise((resolve) => {
      this.settle = resolve;
    });
    this.gain.connect(this.context.destination);
    clearTimeout(suspendTimer);
    active.add(this);
  }

  async begin(
    buffer: AudioBuffer | undefined,
    volume: number,
    fadeIn: number,
  ): Promise<void> {
    if (this.closed) return;
    this.gain.gain.value = fadeIn > 0 ? 0 : volume;

    if (buffer) {
      this.buffer = buffer;
      this.playBuffer(buffer);
    } else {
      const element = new Audio(this.url);
      element.loop = this.loop;
      element.onended = () => this.close("finished");
      this.element = element;
      this.node = this.context.createMediaElementSource(element);
      this.node.connect(this.gain);
      await this.playElement(element);
      if (this.closed) return;
      element.onerror = () => {
        console.error(`Could not play audio: ${this.url}`);
        this.close("stopped");
      };
    }

    if (fadeIn > 0) this.setVolume(volume, fadeIn);
  }

  pause(): void {
    if (this.closed || this.paused) return;
    this.paused = true;
    this.element?.pause();

    if (this.node instanceof AudioBufferSourceNode && this.buffer) {
      const played =
        this.position + this.context.currentTime - this.startedAt;
      this.position = this.loop
        ? played % this.buffer.duration
        : Math.min(played, this.buffer.duration);
      this.detachBuffer(this.node);
    }
  }

  async resume(): Promise<void> {
    if (this.closed || !this.paused) return;
    this.paused = false;
    await startEngine();
    if (this.closed || this.paused) return;
    if (this.element) await this.playElement(this.element);
    else if (this.buffer && !this.node) this.playBuffer(this.buffer);
  }

  setVolume(volume: number, fade = 0): void {
    assertVolume(volume);
    assertDuration(fade);
    if (this.closed) return;
    const { gain } = this.gain;
    const now = this.context.currentTime;
    const from = gain.value;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(fade > 0 ? from : volume, now);
    if (fade > 0) gain.linearRampToValueAtTime(volume, now + fade / 1000);
  }

  stop(fadeOut = 0): void {
    assertDuration(fadeOut);
    if (this.closed) return;
    clearTimeout(this.stopTimer);
    if (fadeOut === 0 || this.paused || !this.node) {
      this.close("stopped");
      return;
    }
    this.setVolume(0, fadeOut);
    this.stopTimer = setTimeout(() => this.close("stopped"), fadeOut);
  }

  close(reason?: RemixSoundEnd): void {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.stopTimer);

    if (this.node instanceof AudioBufferSourceNode) this.detachBuffer(this.node);
    this.node?.disconnect();
    this.gain.disconnect();

    if (this.element) {
      this.element.onended = null;
      this.element.onerror = null;
      this.element.pause();
      this.element.removeAttribute("src");
      this.element.load();
    }

    active.delete(this);
    this.onClose();
    suspendWhenIdle();
    if (reason) this.settle(reason);
  }

  private playBuffer(buffer: AudioBuffer): void {
    const node = this.context.createBufferSource();
    node.buffer = buffer;
    node.loop = this.loop;
    node.onended = () => this.close("finished");
    node.connect(this.gain);
    this.startedAt = this.context.currentTime;
    this.node = node;
    node.start(0, this.position);
  }

  private detachBuffer(node: AudioBufferSourceNode): void {
    node.onended = null;
    node.stop();
    node.disconnect();
    this.node = undefined;
  }

  private async playElement(element: HTMLAudioElement): Promise<void> {
    try {
      await element.play();
    } catch (error) {
      if (this.closed || this.paused) return;
      if (!element.error) throw error;
      throw new Error(`Could not load audio: ${this.url}`, { cause: error });
    }
  }
}

export function createAudio(
  signal: AbortSignal,
  url: (path: string) => string,
): RemixAudio {
  const sounds = new Set<Sound>();

  signal.addEventListener(
    "abort",
    () => {
      for (const sound of [...sounds]) sound.close();
    },
    { once: true },
  );

  async function play(
    path: string,
    { loop = false, volume = 1, fadeIn = 0, overlap = false }: RemixPlayOptions,
  ): Promise<RemixSound> {
    signal.throwIfAborted();
    assertVolume(volume);
    assertDuration(fadeIn);
    const previous = overlap ? [] : soundsOf(path);
    const sound: Sound = new Sound(path, url(path), loop, () => {
      sounds.delete(sound);
      releasePlayed(sound.url);
    });
    sounds.add(sound);
    for (const other of previous) other.stop();

    try {
      await startEngine();
      const file = preloaded.get(sound.url);
      if (file?.buffer && !sound.closed) file.played = true;
      await sound.begin(file?.buffer, volume, fadeIn);
    } catch (error) {
      sound.close("stopped");
      signal.throwIfAborted();
      throw error;
    }

    signal.throwIfAborted();
    return sound;
  }

  async function preload(
    sources: string | readonly string[],
    { unload = "afterPlay" }: RemixPreloadOptions,
  ): Promise<void> {
    signal.throwIfAborted();
    await Promise.all(
      [sources].flat().map((source) => preloadFile(url(source), unload)),
    );
    signal.throwIfAborted();
    warnAboutMemory();
  }

  function unload(sources?: string | readonly string[]): void {
    if (signal.aborted) return;
    if (sources === undefined) preloaded.clear();
    else for (const source of [sources].flat()) preloaded.delete(url(source));
  }

  function soundsOf(path: string): Sound[] {
    const source = url(path);
    return [...sounds].filter((sound) => sound.url === source);
  }

  function stop(path: string, fadeOut?: number): void {
    for (const sound of soundsOf(path)) sound.stop(fadeOut);
  }

  return {
    preload: (paths, options = {}) =>
      quietOnAbort(preload(paths, options), signal),
    unload,
    play: (path, options = {}) => quietOnAbort(play(path, options), signal),
    stop,
    stopAll(fadeOut) {
      for (const sound of [...sounds]) sound.stop(fadeOut);
    },
  };
}
