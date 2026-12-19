import type {
  RemixCamera,
  RemixCameraContext,
  RemixCameraInfo,
  RemixCameraOptions,
} from "@remixapp/sdk";
import { quietOnAbort } from "./abort.js";

const RETRY_MS = 1000;
const MAX_RETRY_MS = 10_000;
const attached = new WeakMap<HTMLVideoElement, () => void>();

function toConstraints(
  options: RemixCameraOptions,
  deviceId?: string,
): MediaStreamConstraints {
  const { facing = "back", width, height } = options;
  return {
    audio: false,
    video: {
      ...(deviceId === undefined
        ? { facingMode: { ideal: facing === "front" ? "user" : "environment" } }
        : { deviceId: { exact: deviceId } }),
      ...(width === undefined ? {} : { width: { ideal: width } }),
      ...(height === undefined ? {} : { height: { ideal: height } }),
    },
  };
}

function stopTracks(stream: MediaStream | undefined): void {
  stream?.getTracks().forEach((track) => track.stop());
}

async function findInput(
  devices: MediaDevices,
  id: string,
): Promise<MediaDeviceInfo | undefined> {
  return (await videoInputs(devices)).find(
    ({ deviceId, label }) =>
      deviceId === id || label.startsWith(`camera2 ${id},`),
  );
}

async function videoInputs(devices: MediaDevices): Promise<MediaDeviceInfo[]> {
  const all = await devices.enumerateDevices();
  return all.filter(({ kind }) => kind === "videoinput");
}

async function listInputs(devices: MediaDevices): Promise<RemixCameraInfo[]> {
  let inputs = await videoInputs(devices);
  if (inputs.some(({ label }) => label === "")) {
    stopTracks(await devices.getUserMedia({ video: true }));
    inputs = await videoInputs(devices);
  }
  return inputs.map(({ deviceId, label }) => ({ id: deviceId, label }));
}

/**
 * Opens the requested camera. Camera labels stay hidden until the page has
 * opened a camera once, so the first attempt may open another one briefly.
 */
async function openStream(
  devices: MediaDevices,
  options: RemixCameraOptions,
  cameras: readonly RemixCameraInfo[],
): Promise<MediaStream> {
  const { facing = "back" } = options;
  const candidates = cameras.filter((camera) => camera.facing === facing);
  const id =
    options.id ??
    (candidates.find(({ autoFocus }) => autoFocus) ?? candidates[0])?.id;
  if (id === undefined) return devices.getUserMedia(toConstraints(options));

  const known = await findInput(devices, id);
  if (known) {
    return devices.getUserMedia(toConstraints(options, known.deviceId));
  }

  const first = await devices.getUserMedia(toConstraints(options));
  const found = await findInput(devices, id);
  if (!found) {
    if (options.id === undefined) return first;
    stopTracks(first);
    throw new Error(`Camera not found: ${id}`);
  }
  if (first.getVideoTracks()[0]?.label === found.label) return first;
  stopTracks(first);
  return devices.getUserMedia(toConstraints(options, found.deviceId));
}

/**
 * `readCameras` supplies lens details the browser cannot report. Without it
 * the browser chooses the camera for the requested side.
 */
export function createCameraContext(
  signal: AbortSignal,
  readCameras?: () => Promise<RemixCameraInfo[]>,
): RemixCameraContext {
  async function attach(
    video: HTMLVideoElement,
    options: RemixCameraOptions,
  ): Promise<RemixCamera> {
    signal.throwIfAborted();
    const { ownerDocument } = video;
    const view = ownerDocument.defaultView;
    const devices = view?.navigator.mediaDevices;
    if (!view || !devices) {
      throw new Error("The camera needs an HTTPS or localhost page");
    }

    attached.get(video)?.();

    let stopped = false;
    let generation = 0;
    let stream: MediaStream | undefined;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let inserted = video.isConnected;

    const release = () => {
      generation += 1;
      clearTimeout(retryTimer);
      stopTracks(stream);
      stream = undefined;
      video.srcObject = null;
    };

    const open = async () => {
      release();
      const current = generation;

      try {
        const cameras = (await readCameras?.()) ?? [];
        if (current !== generation) return;
        const next = await openStream(devices, options, cameras);
        if (current !== generation) {
          stopTracks(next);
          return;
        }
        stream = next;
        next
          .getVideoTracks()[0]
          ?.addEventListener("ended", () => reopen(RETRY_MS), { once: true });
        video.muted = true;
        video.playsInline = true;
        video.srcObject = next;
        await video.play();
      } catch (error) {
        if (current === generation) throw error;
      }
    };

    const reopen = (delay: number) => {
      release();
      if (stopped || ownerDocument.hidden) return;
      retryTimer = setTimeout(() => {
        open().catch((error: unknown) => {
          console.error("Failed to reopen the camera", error);
          reopen(Math.min(Math.max(delay, RETRY_MS) * 2, MAX_RETRY_MS));
        });
      }, delay);
    };

    const onVisibilityChange = () => {
      if (ownerDocument.hidden) release();
      else reopen(0);
    };

    const observer = new view.MutationObserver(() => {
      if (video.isConnected) inserted = true;
      else if (inserted) stop();
    });

    const stop = () => {
      if (stopped) return;
      stopped = true;
      release();
      observer.disconnect();
      ownerDocument.removeEventListener("visibilitychange", onVisibilityChange);
      signal.removeEventListener("abort", stop);
      if (attached.get(video) === stop) attached.delete(video);
    };

    attached.set(video, stop);
    signal.addEventListener("abort", stop, { once: true });
    ownerDocument.addEventListener("visibilitychange", onVisibilityChange);
    observer.observe(ownerDocument, { childList: true, subtree: true });

    try {
      if (!ownerDocument.hidden) await open();
    } catch (error) {
      stop();
      throw error;
    }

    signal.throwIfAborted();
    return { stop };
  }

  async function list(): Promise<RemixCameraInfo[]> {
    signal.throwIfAborted();
    if (readCameras) return readCameras();
    if (!navigator.mediaDevices) {
      throw new Error("The camera needs an HTTPS or localhost page");
    }
    return listInputs(navigator.mediaDevices);
  }

  return {
    list: () => quietOnAbort(list(), signal),
    attach: (video, options = {}) =>
      quietOnAbort(attach(video, options), signal),
  };
}
