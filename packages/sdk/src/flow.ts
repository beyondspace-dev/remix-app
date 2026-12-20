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

export interface RemixFlowState<Args = unknown> {
  /** Text shown to operators. Defaults to the state name. */
  label?: string;

  /**
   * Arguments used when the state is entered without any, as operators,
   * `next()` and `initial` do. Without it they cannot enter a state whose
   * `enter` takes arguments.
   */
  preset?: NoInfer<Args>;

  /**
   * Runs every time the flow enters this state. Annotating the second
   * parameter makes `go()` require arguments of that type.
   */
  enter?(scope: RemixFlowScope, args: Args): void | Promise<void>;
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

/** Options of `go()`. `args` is required by states that take arguments. */
export type RemixFlowGoOptions<
  State extends string,
  Args,
> = RemixFlowMoveOptions<State> &
  (unknown extends Args ? { args?: undefined } : { args: Args });

/**
 * One stay in a state. Entering a state always creates a new entry, and an
 * existing entry never changes.
 */
export type RemixFlowEntry<
  State extends string = string,
  Args extends Record<State, unknown> = Record<State, unknown>,
> = State extends State
  ? {
      readonly state: State;
      readonly args: RemixFlowEntryArgs<State, Args[State]>;
      /** The scope that `enter` receives. It ends with this entry. */
      readonly scope: RemixFlowScope;
    }
  : never;

/** `undefined` for a known state without arguments. */
type RemixFlowEntryArgs<State extends string, Args> = unknown extends Args
  ? string extends State
    ? unknown
    : undefined
  : Args;

/** States of a union that cannot be entered without arguments. */
type StateWithArgs<
  State extends string,
  Args extends Record<State, unknown>,
> = State extends State
  ? unknown extends Args[State]
    ? never
    : State
  : never;

/** Compares positions in the order in which the states are defined. */
export type RemixFlowOrder = "<" | "<=" | ">" | ">=";

/**
 * A named part of the project that is in exactly one state at a time. Several
 * flows run independently of each other.
 */
export interface RemixFlow<
  State extends string = string,
  Args extends Record<State, unknown> = Record<State, unknown>,
> {
  readonly name: string;
  readonly states: readonly State[];
  readonly current: State;

  /** The current state with its arguments and scope. */
  readonly entry: RemixFlowEntry<keyof Args & string, Args>;

  /**
   * Returns the current entry when the flow is in the given state and throws
   * otherwise. Keep the result to stay with that entry after the flow moves on.
   */
  expect<Name extends State>(state: Name): RemixFlowEntry<Name, Args>;

  /**
   * Compares the current state with another one in the order in which they are
   * defined. It does not tell whether the flow has ever been in that state.
   *
   * @example
   * story.is(">=", "charging"); // in "charging" or any state after it
   */
  is(order: RemixFlowOrder, state: State): boolean;

  /** Narrows an arbitrary string, such as an MQTT payload, to a state name. */
  has(state: string): state is State;

  /**
   * Enters a state without running the ones in between. Returns `false` when
   * `from` does not match, the project stopped, or the flow is already there.
   * Passing `args` enters the state again even when the flow is already there.
   */
  go<Name extends State>(
    state: Name,
    ...options: [StateWithArgs<Name, Args>] extends [never]
      ? [options?: RemixFlowGoOptions<State, unknown>]
      : [options: RemixFlowGoOptions<State, Args[StateWithArgs<Name, Args>]>]
  ): boolean;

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
export type RemixFlowFactory = <Args extends Record<string, unknown>>(
  name: string,
  states: { [State in keyof Args]: RemixFlowState<Args[State]> },
  options?: RemixFlowOptions<NoInfer<keyof Args & string>>,
) => RemixFlow<keyof Args & string, Args>;
