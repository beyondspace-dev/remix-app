import type { RemixAppContext } from "./context.js";
import { readContext } from "./context-key.js";

/** The same context that the Host passes to `mount`, ready on import. */
export const context: RemixAppContext = readContext();
