import { untrack } from "svelte";
import { createSubscriber } from "svelte/reactivity";
import type { RemixFlow } from "./flow.js";

export {
  componentScope,
  type RemixComponentScope,
} from "./component-scope.svelte.js";

/**
 * Makes `current`, `entry`, `expect()` and `is()` reactive in Svelte 5
 * templates, `$derived` and `$effect`.
 */
export function reactive<
  State extends string,
  Args extends Record<State, unknown>,
>(flow: RemixFlow<State, Args>): RemixFlow<State, Args> {
  const track = createSubscriber((update) => {
    let ready = false;
    const unsubscribe = flow.subscribe(() => {
      if (ready) update();
    });
    ready = true;
    return unsubscribe;
  });

  return {
    name: flow.name,
    states: flow.states,
    get current() {
      track();
      return flow.current;
    },
    get entry() {
      track();
      return flow.entry;
    },
    expect(state) {
      track();
      return flow.expect(state);
    },
    is(order, state) {
      track();
      return flow.is(order, state);
    },
    has: (state): state is State => flow.has(state),
    go: (state, ...options) => untrack(() => flow.go(state, ...options)),
    next: (options) => untrack(() => flow.next(options)),
    subscribe: (listener) => flow.subscribe(listener),
  };
}
