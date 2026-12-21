import type { RemixImages } from "@remixapp/sdk";
import { quietOnAbort } from "./abort.js";

interface PreloadedImage {
  image: HTMLImageElement;
  loading: Promise<void>;
}

/**
 * Keeps images alive in the project document. The browser only reuses a
 * decoded image without a blank frame while something in the same document
 * still refers to it.
 */
export function createImages(
  signal: AbortSignal,
  url: (source: string) => string,
  getDocument: () => Document,
): RemixImages {
  const preloaded = new Map<string, PreloadedImage>();
  signal.addEventListener("abort", () => preloaded.clear(), { once: true });

  function preloadImage(src: string): Promise<void> {
    const known = preloaded.get(src);
    if (known) return known.loading;

    const image = getDocument().createElement("img");
    image.src = src;
    const loading = image.decode().catch((cause: unknown) => {
      if (preloaded.get(src)?.image === image) preloaded.delete(src);
      throw new Error(`Could not load image: ${src}`, { cause });
    });
    preloaded.set(src, { image, loading });
    return loading;
  }

  return scopeImages(signal, {
    async preload(sources: string | readonly string[]) {
      await Promise.all(
        [sources].flat().map((source) => preloadImage(url(source))),
      );
    },
    unload(sources?: string | readonly string[]) {
      if (sources === undefined) preloaded.clear();
      else for (const source of [sources].flat()) preloaded.delete(url(source));
    },
  });
}

/** Shares preloaded images with a scope that ends before the project does. */
export function scopeImages(
  signal: AbortSignal,
  images: RemixImages,
): RemixImages {
  async function preload(sources: string | readonly string[]): Promise<void> {
    signal.throwIfAborted();
    try {
      await images.preload(sources);
    } finally {
      signal.throwIfAborted();
    }
  }

  return {
    preload: (sources) => quietOnAbort(preload(sources), signal),
    unload(sources) {
      if (!signal.aborted) images.unload(sources);
    },
  };
}
