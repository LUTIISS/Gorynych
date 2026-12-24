/** Keeps the screen from going dark while something is going on that would end with it. Returns the way to let it. */
export function stayAwake(): () => void {
  const lock = navigator.wakeLock?.request("screen").catch(() => undefined);
  return () => void lock?.then((held) => held?.release());
}
