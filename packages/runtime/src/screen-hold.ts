/**
 * Combines every keep-awake request of one mount into a single native hold.
 */
export function createScreenHold(
  signal: AbortSignal,
  apply: (enabled: boolean) => Promise<void>,
): () => () => void {
  let holds = 0;

  const update = (enabled: boolean) =>
    void apply(enabled).catch((error: unknown) =>
      console.error("Failed to change the screen hold", error),
    );

  signal.addEventListener(
    "abort",
    () => {
      if (holds > 0) update(false);
    },
    { once: true },
  );

  return () => {
    if (signal.aborted) return () => undefined;
    let held = true;
    holds += 1;
    if (holds === 1) update(true);

    return () => {
      if (!held || signal.aborted) return;
      held = false;
      holds -= 1;
      if (holds === 0) update(false);
    };
  };
}
