export interface BrightnessControl {
  /** Applies a value that lasts until its owner releases it. */
  request(owner: object, value: number): Promise<void>;
  release(owner: object): Promise<void>;
  /** Applies a value that outlives every owner. */
  set(value: number): Promise<void>;
  settled(): Promise<void>;
}

/**
 * Lets the most recent brightness request win and restores the previous one
 * when its owner ends.
 */
export function createBrightnessControl(
  read: () => Promise<number>,
  write: (value: number) => Promise<void>,
): BrightnessControl {
  const requests = new Map<object, number>();
  const lasting = {};
  let base: number | undefined;
  let changed = false;
  let queue: Promise<void> = Promise.resolve();

  const isOwned = () => [...requests.keys()].some((key) => key !== lasting);

  async function update(): Promise<void> {
    if (!changed) return;
    if (base === undefined && isOwned()) base = await read();

    changed = false;
    const value = [...requests.values()].at(-1) ?? base;
    if (!isOwned()) {
      requests.clear();
      base = undefined;
    }
    if (value !== undefined) await write(value);
  }

  function apply(): Promise<void> {
    changed = true;
    const result = queue.then(update);
    queue = result.catch(() => undefined);
    return result;
  }

  function request(owner: object, value: number): Promise<void> {
    requests.delete(owner);
    requests.set(owner, value);
    return apply();
  }

  return {
    request,
    release: (owner) =>
      requests.delete(owner) ? apply() : Promise.resolve(),
    set: (value) => request(lasting, value),
    settled: () => queue,
  };
}
