import { REMIX_CREATE_SCOPE } from "@remixapp/sdk";
import type {
  RemixAppContext,
  RemixFlow,
  RemixFlowOptions,
  RemixFlowScope,
  RemixFlowState,
  RemixHostAppContext,
  RemixProjectServices,
  RemixVibrationContext,
} from "@remixapp/sdk";
import { createAudio } from "./audio.js";
import {
  createBrightnessControl,
  type BrightnessControl,
} from "./brightness.js";
import { createCameraContext } from "./camera.js";
import { guardProjectContext } from "./guard.js";
import { SubscriptionScope } from "./subscriptions.js";

const NAME_PATTERN = /^[a-zA-Z0-9._-]{1,64}$/;
const MOVE_COMMAND = "remix.flow.go";

export interface FlowView {
  name: string;
  label: string;
  current: string;
  states: { id: string; label: string }[];
}

export interface FlowOperator {
  flows: FlowView[];
  move(flow: string, state: string): void;
}

interface FlowEntry {
  flow: RemixFlow;
  operator: boolean;
  /** Enters the initial state unless the project already moved on. */
  start(): void;
  view(): FlowView;
  close(): void;
}

interface OwnedVibration {
  project: RemixVibrationContext;
  create(scope: SubscriptionScope): RemixVibrationContext;
}

/** Stops a vibration only while its owner is still the latest one to vibrate. */
function createOwnedVibration(source: RemixVibrationContext): OwnedVibration {
  let owner: object | undefined;

  const own = (next?: object): RemixVibrationContext => ({
    play(effect) {
      owner = next;
      return source.play(effect);
    },
    trigger(duration, intensity) {
      owner = next;
      return source.trigger(duration, intensity);
    },
    async stop() {
      if (next && owner !== next) return;
      owner = undefined;
      await source.stop();
    },
  });

  return {
    project: own(),
    create(scope) {
      const vibration = own(scope);
      scope.add(() => vibration.stop());
      return vibration;
    },
  };
}

function createScopeContext(
  scope: SubscriptionScope,
  context: RemixFlowScope,
  brightness: BrightnessControl,
  vibration: OwnedVibration,
  reason: string,
): RemixFlowScope {
  const { device, events, manager, resources, session } = context;
  const { signal } = scope.lifecycle;
  scope.add(() => brightness.release(scope));

  return guardProjectContext(
    {
      ...context,
      lifecycle: scope.lifecycle,
      audio: createAudio(signal, resources.url),
      events: {
        on: (type, listener) =>
          scope.add(
            events.on(type, (event) => {
              if (!signal.aborted) listener(event);
            }),
          ),
      },
      session: Object.create(session, {
        on: {
          value: (...args: Parameters<typeof session.on>) =>
            scope.add(session.on(...args)),
        },
      }),
      manager: {
        ...manager,
        commands: {
          register(type, command) {
            if (signal.aborted) return () => undefined;
            return scope.add(manager.commands.register(type, command));
          },
        },
      },
      device: {
        ...device,
        screen: {
          ...device.screen,
          keepAwake: () => scope.add(device.screen.keepAwake()),
          setBrightness: (value) => brightness.request(scope, value),
        },
        vibration: vibration.create(scope),
        camera: createCameraContext(signal, device.camera.list),
      },
    },
    signal,
    () => undefined,
    reason,
  );
}

type ManagerCommands = RemixProjectServices["manager"]["commands"];

/** Lets a new owner take over a command that the previous one still holds. */
function createReplaceableCommands(source: ManagerCommands): ManagerCommands {
  const owners = new Map<string, () => void>();

  return {
    register(type, command) {
      owners.get(type)?.();
      const unregister = source.register(type, command);
      const release = () => {
        if (owners.get(type) !== release) return;
        owners.delete(type);
        unregister();
      };
      owners.set(type, release);
      return release;
    },
  };
}

function createFlow(
  name: string,
  states: Record<string, RemixFlowState>,
  options: RemixFlowOptions,
  createContext: (scope: SubscriptionScope) => RemixFlowScope,
  onChange: () => void,
): FlowEntry {
  const ids = Object.keys(states);
  const listeners = new Set<{ notify(state: string): void }>();
  let scope: SubscriptionScope | undefined;
  let closed = false;

  const has = (state: string): state is string => ids.includes(state);

  function assertState(state: string): void {
    if (!has(state)) throw new Error(`Flow "${name}" has no state "${state}"`);
  }

  if (!NAME_PATTERN.test(name)) throw new Error(`Invalid flow name: ${name}`);
  const initial = options.initial ?? ids[0];
  if (initial === undefined) throw new Error(`Flow "${name}" has no states`);
  assertState(initial);
  let current = initial;

  function leave(): void {
    void scope?.clear().catch((error: unknown) => {
      console.error(`Flow "${name}" failed to clean up "${current}"`, error);
    });
  }

  async function enter(entered: SubscriptionScope): Promise<void> {
    const state = current;
    try {
      await states[state]?.enter?.(createContext(entered));
    } catch (error) {
      if (entered.lifecycle.signal.aborted) return;
      console.error(`Flow "${name}" failed to enter "${state}"`, error);
    }
  }

  function notify(entered: SubscriptionScope): void {
    for (const listener of [...listeners]) {
      if (entered.lifecycle.signal.aborted) return;
      if (!listeners.has(listener)) continue;
      try {
        listener.notify(current);
      } catch (error) {
        console.error(`Flow "${name}" listener failed`, error);
      }
    }
  }

  const flow: RemixFlow = {
    name,
    states: Object.freeze([...ids]),
    get current() {
      return current;
    },
    has,
    go(state, { from } = {}) {
      assertState(state);
      if (closed || state === current) return false;
      if (from !== undefined && ![from].flat().includes(current)) return false;

      leave();
      current = state;
      const entered = new SubscriptionScope();
      scope = entered;
      onChange();
      notify(entered);
      if (!entered.lifecycle.signal.aborted) void enter(entered);
      return true;
    },
    next(options) {
      const state = ids[ids.indexOf(current) + 1];
      return state === undefined ? false : flow.go(state, options);
    },
    subscribe(listener) {
      const entry = { notify: listener };
      if (!closed) listeners.add(entry);
      listener(current);
      return () => {
        listeners.delete(entry);
      };
    },
  };

  return {
    flow,
    operator: options.operator ?? true,
    start() {
      if (closed || scope) return;
      scope = new SubscriptionScope();
      void enter(scope);
    },
    view: () => ({
      name,
      label: options.label ?? name,
      current,
      states: ids.map((id) => ({ id, label: states[id]?.label ?? id })),
    }),
    close() {
      closed = true;
      listeners.clear();
      leave();
    },
  };
}

/**
 * Adds `context.flow` and component scopes, and lets project-wide and scoped
 * requests share the brightness and vibration of the device.
 */
export function withFlows(
  source: RemixFlowScope,
  subscriptions: SubscriptionScope,
  onChange: (operator: FlowOperator) => void,
): RemixHostAppContext {
  const { signal } = subscriptions.lifecycle;
  const { device, manager } = source;
  const entries = new Map<string, FlowEntry>();
  const vibration = createOwnedVibration(device.vibration);
  const brightness = createBrightnessControl(
    async () => (await device.status.screen.get()).brightness ?? 1,
    device.screen.setBrightness,
  );
  const context: RemixFlowScope = {
    ...source,
    device: {
      ...device,
      screen: { ...device.screen, setBrightness: brightness.set },
      vibration: vibration.project,
    },
  };
  const createContext = (scope: SubscriptionScope) =>
    createScopeContext(
      scope,
      context,
      brightness,
      vibration,
      "its flow state ended",
    );
  const componentContext: RemixFlowScope = {
    ...context,
    manager: {
      ...manager,
      commands: createReplaceableCommands(manager.commands),
    },
  };
  let registered = false;
  let mounted = false;

  source.events.on("project:lifecycle", ({ state }) => {
    if (mounted || state !== "mounted") return;
    mounted = true;
    for (const entry of [...entries.values()]) entry.start();
  });

  function move(name: string, state: string): void {
    const entry = entries.get(name);
    if (!entry?.operator) throw new Error(`Unknown flow: ${name}`);
    entry.flow.go(state);
  }

  function publish(): void {
    const flows = [...entries.values()]
      .filter((entry) => entry.operator)
      .map((entry) => entry.view());
    onChange({ flows, move });
  }

  function registerCommand(): void {
    if (registered) return;
    registered = true;
    manager.commands.register(MOVE_COMMAND, {
      label: "Change flow state",
      parameters: {
        flow: { type: "string", label: "Flow", required: true },
        state: { type: "string", label: "State", required: true },
      },
      execution: "wake-and-run",
      handler({ flow, state }) {
        move(String(flow), String(state));
      },
    });
  }

  function define(
    name: string,
    states: Record<string, RemixFlowState>,
    options: RemixFlowOptions = {},
  ): RemixFlow {
    signal.throwIfAborted();
    const entry = createFlow(name, states, options, createContext, () => {
      if (entry.operator) publish();
    });
    const previous = entries.get(name);
    if (previous) {
      console.warn(`Flow "${name}" was defined again and starts over`);
      previous.close();
    }
    entries.set(name, entry);
    if (entry.operator) registerCommand();
    if (entry.operator || previous?.operator) publish();
    if (mounted) queueMicrotask(entry.start);
    return entry.flow;
  }

  function createScope() {
    const owned = new SubscriptionScope();
    const release = () => {
      void owned.clear().catch((error: unknown) => {
        console.error("Failed to clean up a component", error);
      });
    };
    const scope = createScopeContext(
      owned,
      componentContext,
      brightness,
      vibration,
      "its component was destroyed",
    );
    if (signal.aborted) release();
    signal.addEventListener("abort", release, {
      signal: owned.lifecycle.signal,
    });
    return { scope, release };
  }

  signal.addEventListener(
    "abort",
    () => {
      for (const entry of entries.values()) entry.close();
      entries.clear();
      onChange({ flows: [], move });
    },
    { once: true },
  );
  subscriptions.add(() => brightness.settled());

  return {
    ...context,
    flow: define as RemixAppContext["flow"],
    [REMIX_CREATE_SCOPE]: createScope,
  };
}
