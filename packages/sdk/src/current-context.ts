import type { RemixAppContext } from "./context.js";
import { REMIX_CONTEXT_KEY } from "./context-key.js";

function readContext(): RemixAppContext {
  const context: RemixAppContext | undefined = Reflect.get(
    globalThis,
    REMIX_CONTEXT_KEY,
  );
  if (!context) {
    throw new Error(
      "@remixapp/sdk/context works only in a project running on a remixApp Host",
    );
  }
  return context;
}

/** The same context that the Host passes to `mount`, ready on import. */
export const context: RemixAppContext = readContext();
