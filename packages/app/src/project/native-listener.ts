export interface NativeListenerHandle {
  remove(): Promise<void>;
}

/**
 * Registers a native listener and releases its target on removal.
 *
 * Capacitor keeps every listener callback for the lifetime of the WebView, even
 * after `remove()`. Passing project callbacks directly would therefore retain
 * the whole document of every past mount.
 */
export async function listenNative<T>(
  register: (listener: (event: T) => void) => Promise<NativeListenerHandle>,
  listener: (event: T) => void,
): Promise<NativeListenerHandle> {
  const target: { listener?: (event: T) => void } = { listener };
  const handle = await register((event) => target.listener?.(event));

  return {
    async remove() {
      delete target.listener;
      await handle.remove();
    },
  };
}
