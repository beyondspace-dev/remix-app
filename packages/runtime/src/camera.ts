import type {
  RemixCamera,
  RemixCameraContext,
  RemixCameraOptions,
} from "@remixapp/sdk";
import { quietOnAbort } from "./abort.js";

const RETRY_MS = 1000;
const MAX_RETRY_MS = 10_000;
const attached = new WeakMap<HTMLVideoElement, () => void>();

function toConstraints(options: RemixCameraOptions): MediaStreamConstraints {
  const { facing = "back", width, height } = options;
  return {
    audio: false,
    video: {
      facingMode: { ideal: facing === "front" ? "user" : "environment" },
      ...(width === undefined ? {} : { width: { ideal: width } }),
      ...(height === undefined ? {} : { height: { ideal: height } }),
    },
  };
}

function stopTracks(stream: MediaStream | undefined): void {
  stream?.getTracks().forEach((track) => track.stop());
}

export function createCameraContext(signal: AbortSignal): RemixCameraContext {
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
        const next = await devices.getUserMedia(toConstraints(options));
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

  return {
    attach: (video, options = {}) =>
      quietOnAbort(attach(video, options), signal),
  };
}
