import type {
  RemixEventContext,
  RemixEventMap,
  RemixEventUnsubscribe,
} from "@remixapp/sdk";

import type { SubscriptionScope } from "./subscriptions.js";

export interface RuntimeEventSource<T> {
  on(listener: (event: T) => void): RemixEventUnsubscribe;
}

export class EventBus implements RemixEventContext {
  private readonly listeners = new Map<
    keyof RemixEventMap,
    Set<(event: never) => void>
  >();
  private readonly sources = new Map<
    keyof RemixEventMap,
    RuntimeEventSource<never>
  >();

  constructor(private readonly subscriptions: SubscriptionScope) {}

  on<K extends keyof RemixEventMap>(
    type: K,
    listener: (event: RemixEventMap[K]) => void,
  ): RemixEventUnsubscribe {
    const { signal } = this.subscriptions.lifecycle;
    if (signal.aborted) return () => undefined;

    const source = this.sources.get(type);

    if (source) {
      return source.on((event) => {
        if (!signal.aborted) listener(event as RemixEventMap[K]);
      });
    }

    const listeners =
      this.listeners.get(type) ?? new Set<(event: never) => void>();
    listeners.add(listener as (event: never) => void);
    this.listeners.set(type, listeners);

    return this.subscriptions.add(() => {
      listeners.delete(listener as (event: never) => void);
    });
  }

  bindSource<K extends keyof RemixEventMap>(
    type: K,
    source: RuntimeEventSource<RemixEventMap[K]>,
  ): void {
    this.sources.set(type, source as RuntimeEventSource<never>);
  }

  emit<K extends keyof RemixEventMap>(type: K, event: RemixEventMap[K]): void {
    if (this.subscriptions.lifecycle.signal.aborted) return;

    this.listeners.get(type)?.forEach((listener) => {
      try {
        const result = listener(event as never);
        void Promise.resolve(result).catch(error => console.error("Event listener failed", type, error));
      } catch (error) {
        console.error("Event listener failed", type, error);
      }
    });
  }
}
