export async function bounded<T>(
  promise: Promise<T>,
  ms: number,
  phase: string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(phase + " timed out")), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
