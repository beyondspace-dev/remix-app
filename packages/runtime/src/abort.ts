/**
 * Passes a result through, but keeps rejections caused by a stopped project
 * from surfacing as unhandled errors.
 */
export function quietOnAbort<T>(
  promise: Promise<T>,
  signal: AbortSignal,
): Promise<T> {
  const result = promise.catch((error: unknown) => {
    if (signal.aborted) result.catch(() => undefined);
    throw error;
  });
  return result;
}
