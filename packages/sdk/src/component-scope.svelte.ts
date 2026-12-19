/// <reference types="svelte" />
import { REMIX_CREATE_SCOPE, readContext } from "./context-key.js";
import type { RemixFlowScope } from "./flow.js";

/**
 * The project context limited to one component.
 *
 * It releases the same things as a flow scope, when the component is destroyed
 * instead of when a state ends.
 */
export interface RemixComponentScope extends RemixFlowScope {}

/**
 * Creates a context that lasts as long as the calling component, even when the
 * component fails to initialise. Call it while the component is being
 * initialised, like `onMount` or `getContext`.
 */
export function componentScope(): RemixComponentScope {
  let release = () => {};
  $effect.pre(() => () => release());

  const handle = readContext()[REMIX_CREATE_SCOPE]();
  release = handle.release;
  return handle.scope;
}
