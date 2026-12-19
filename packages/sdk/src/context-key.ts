import type { RemixAppContext } from "./context.js";
import type { RemixFlowScope } from "./flow.js";

/**
 * Property of the project window through which the Host shares the context with
 * `@remixapp/sdk/context`. Projects import that module instead.
 */
export const REMIX_CONTEXT_KEY = "__remixAppContext";

/**
 * Method of the Host context behind `componentScope()` in
 * `@remixapp/sdk/svelte`. Projects call that function instead.
 */
export const REMIX_CREATE_SCOPE: unique symbol = Symbol.for(
  "remixapp.createScope",
);

export interface RemixScopeHandle {
  readonly scope: RemixFlowScope;
  release(): void;
}

export interface RemixHostAppContext extends RemixAppContext {
  [REMIX_CREATE_SCOPE](): RemixScopeHandle;
}

export function readContext(): RemixHostAppContext {
  const context: RemixHostAppContext | undefined = Reflect.get(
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
