/**
 * One question at a time. `now` is for the clock: while a question is on its way there is no second one. `anew` is for whoever has changed something: that
 * question may have been answered before, so another one follows it, one for all who have waited.
 */
export function inTurn(ask: () => Promise<void>) {
  let onItsWay: Promise<void> | undefined;
  let next: Promise<void> | undefined;
  const begin = (): Promise<void> => {
    const one = ask().finally(() => {
      if (onItsWay === one) onItsWay = undefined;
    });
    onItsWay = one;
    return one;
  };
  return {
    now() {
      if (!onItsWay) void begin();
    },
    anew(): Promise<void> {
      if (!onItsWay) return begin();
      next ??= onItsWay.then(() => {
        next = undefined;
        return begin();
      });
      return next;
    },
  };
}
