/** What the machine needs from outside, so that tests can stand in for the Mac. `T` is what can be chosen: a mode, or a model and its effort. */
export interface Wires<T> {
  /** Asks the Mac. Rejects when it refuses or does not answer. */
  change(memberId: string, choice: T): Promise<unknown>;
  /** What the Mac last said about a member, and how new that is. */
  known(memberId: string): { choice: T; rev: number } | undefined;
  /**
   * What to show instead of the known. A choice is shown at once. When a wish goes, that is `soon` enough:
   * together with the news that has come instead of it, or the old one would flash in between.
   */
  show(wishes: Record<string, T>, soon: boolean): void;
  failed(memberId: string, error: unknown): void;
  isSame?(one: T, other: T): boolean;
}

export interface Wishes<T> {
  /** With `settle` the Mac hears only the choice that has stood for that long. */
  wish(memberIds: string[], choice: T, settle?: number): void;
  /** Sends at once what is still settling, and resolves when the Mac has answered: to false when it has refused. */
  settled(memberIds: string[]): Promise<boolean>;
  /** The Mac has told something new. */
  look(): void;
}

interface Wish<T> {
  choice: T;
  settling?: ReturnType<typeof setTimeout>;
  /** The Mac is being asked. Resolves to whether it has agreed to the last choice. */
  asking?: Promise<boolean>;
  /** The Mac has agreed, and this is how new its last word was then. */
  agreedAt?: number;
}

/**
 * What is chosen is shown at that moment, and is taken back if the Mac refuses.
 *
 * Two things here are about safety. Going round with Shift+Tab passes through "decides by itself", and an agent at work
 * must not get that freedom for the blink in between, so a choice made that way has to stand for a moment first. And a
 * member has one request on its way at a time: two at once could arrive in the wrong order, and the member would act
 * more freely than the page says.
 */
export function createWishes<T>({ change, known, show, failed, isSame = Object.is }: Wires<T>): Wishes<T> {
  const wishes = new Map<string, Wish<T>>();

  const tell = (soon: boolean) => show(Object.fromEntries([...wishes].map(([id, { choice }]) => [id, choice])), soon);
  const isKnown = (now: { choice: T } | undefined, { choice }: Wish<T>) => now !== undefined && isSame(now.choice, choice);

  const drop = (id: string) => {
    wishes.delete(id);
    tell(true);
  };

  const ask = async (id: string, wish: Wish<T>): Promise<boolean> => {
    while (!isKnown(known(id), wish) || wish.agreedAt !== undefined) {
      const { choice } = wish;
      let problem: { error: unknown } | undefined;
      try {
        await change(id, choice);
      } catch (error) {
        problem = { error };
      }
      wish.agreedAt = problem ? undefined : (known(id)?.rev ?? 0);
      if (isSame(wish.choice, choice)) {
        if (!problem) return true;
        drop(id);
        failed(id, problem.error);
        return false;
      }
      // Another one has been chosen meanwhile. If it is still settling, its own time will come.
      if (wish.settling !== undefined) return true;
    }
    // Gone round and back to where it was.
    drop(id);
    return true;
  };

  const send = (id: string, wish: Wish<T>): Promise<boolean> => {
    wish.asking ??= ask(id, wish).finally(() => {
      wish.asking = undefined;
      look();
    });
    return wish.asking;
  };

  const look = () => {
    for (const [id, wish] of [...wishes]) {
      if (wish.agreedAt === undefined || wish.asking || wish.settling !== undefined) continue;
      const now = known(id);
      // Until the news comes by the stream the wish is shown. Something newer may also be another person's choice.
      if (!now || isKnown(now, wish) || now.rev > wish.agreedAt) drop(id);
    }
  };

  return {
    wish(memberIds, choice, settle = 0) {
      for (const id of memberIds) {
        const wish = wishes.get(id) ?? { choice };
        wish.choice = choice;
        clearTimeout(wish.settling);
        wish.settling = undefined;
        wishes.set(id, wish);
        if (settle > 0) {
          wish.settling = setTimeout(() => {
            wish.settling = undefined;
            void send(id, wish);
          }, settle);
        } else {
          void send(id, wish);
        }
      }
      tell(false);
    },
    async settled(memberIds) {
      const answers = memberIds.map((id) => {
        const wish = wishes.get(id);
        // Nothing was chosen, or the Mac has agreed and only the news of it is on its way.
        if (!wish || (wish.agreedAt !== undefined && !wish.asking && wish.settling === undefined)) return true;
        clearTimeout(wish.settling);
        wish.settling = undefined;
        return send(id, wish);
      });
      return (await Promise.all(answers)).every(Boolean);
    },
    look,
  };
}
