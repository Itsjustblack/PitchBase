/** Gives up on work that does not answer in time, rather than waiting for ever. */
export async function within<T>(work: PromiseLike<T>, ms: number, message: string) {
  let timer: NodeJS.Timeout | undefined;
  const tooSlow = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error(message)), ms)));
  try {
    return await Promise.race([work, tooSlow]);
  } finally {
    clearTimeout(timer);
  }
}
