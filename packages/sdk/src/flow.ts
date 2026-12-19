import type { RemixAppContext } from "./context.js";

/**
 * The project context limited to one flow state.
 *
 * Timers, sounds, event and session subscriptions, Manager commands, the
 * camera, vibration, brightness and keep-awake requests made through it are
 * released when the flow leaves the state. Asynchronous calls made after that
 * reject with `AbortError`. Settings without a release, such as orientation or
 * the Host panel, keep the last value.
 */
export interface RemixFlowScope extends Omit<RemixAppContext, "flow"> {}

export interface RemixFlowState {
  /** Text shown to operators. Defaults to the state name. */
  label?: string;

  /** Runs every time the flow enters this state. */
  enter?(scope: RemixFlowScope): void | Promise<void>;
}

export interface RemixFlowOptions<State extends string = string> {
  /** Defaults to the first state. */
  initial?: State;

  /** Text shown to operators. Defaults to the flow name. */
  label?: string;

  /**
   * Lets operators see and change the state from the Host panel and Desktop
   * Manager. Defaults to `true`.
   */
  operator?: boolean;
}

export interface RemixFlowMoveOptions<State extends string = string> {
  /** Moves only when the flow is in this state, or in one of these states. */
  from?: State | readonly State[];
}

/**
 * A named part of the project that is in exactly one state at a time. Several
 * flows run independently of each other.
 */
export interface RemixFlow<State extends string = string> {
  readonly name: string;
  readonly states: readonly State[];
  readonly current: State;

  /** Narrows an arbitrary string, such as an MQTT payload, to a state name. */
  has(state: string): state is State;

  /**
   * Enters a state without running the ones in between. Returns `false` when
   * the flow is already there, `from` does not match, or the project stopped.
   */
  go(state: State, options?: RemixFlowMoveOptions<State>): boolean;

  /** Enters the state defined after the current one, if there is any. */
  next(options?: RemixFlowMoveOptions<State>): boolean;

  /**
   * Calls the listener with the current state and again after every change.
   * Compatible with Svelte stores.
   */
  subscribe(listener: (state: State) => void): () => void;
}

/**
 * Defines a flow. Its initial state is entered once the project is mounted, or
 * right after the code that defines the flow when that is later. Defining the
 * same name again replaces the earlier flow.
 */
export type RemixFlowFactory = <State extends string>(
  name: string,
  states: Record<State, RemixFlowState>,
  options?: RemixFlowOptions<NoInfer<State>>,
) => RemixFlow<State>;
