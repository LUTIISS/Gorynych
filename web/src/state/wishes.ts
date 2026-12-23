import type { Mode } from "@/api/types";

/** What the machine needs from outside, so that tests can stand in for the Mac. */
export interface Wires {
  /** Asks the Mac. Rejects when it refuses or does not answer. */
  change(memberId: string, mode: Mode): Promise<unknown>;
  /** What the Mac last said about a member, and how new that is. */
  known(memberId: string): { mode: Mode; rev: number } | undefined;
  /**
   * The modes to show instead of the known ones. A choice is shown at once. When a wish goes, that is `soon` enough:
   * together with the news that has come instead of it, or the old mode would flash in between.
   */
  show(wishes: Record<string, Mode>, soon: boolean): void;
  failed(memberId: string, error: unknown): void;
}

export interface Wishes {
  /** With `settle` the Mac hears only the choice that has stood for that long. */
  wish(memberIds: string[], mode: Mode, settle?: number): void;
  /** Sends at once what is still settling, and resolves when the Mac has answered: to false when it has refused. */
  settled(memberIds: string[]): Promise<boolean>;
  /** The Mac has told something new. */
  look(): void;
}

interface Wish {
  mode: Mode;
  settling?: ReturnType<typeof setTimeout>;
  /** The Mac is being asked. Resolves to whether it has agreed to the last choice. */
  asking?: Promise<boolean>;
  /** The Mac has agreed, and this is how new its last word was then. */
  agreedAt?: number;
}

/**
 * A mode is shown the moment it is chosen and is taken back if the Mac refuses.
 *
 * Two things here are about safety. Going round with Shift+Tab passes through "decides by itself", and an agent at work
 * must not get that freedom for the blink in between, so a choice made that way has to stand for a moment first. And a
 * member has one request on its way at a time: two at once could arrive in the wrong order, and the member would act
 * more freely than the page says.
 */
export function createWishes({ change, known, show, failed }: Wires): Wishes {
  const wishes = new Map<string, Wish>();

  const tell = (soon: boolean) => show(Object.fromEntries([...wishes].map(([id, { mode }]) => [id, mode])), soon);

  const drop = (id: string) => {
    wishes.delete(id);
    tell(true);
  };

  const ask = async (id: string, wish: Wish): Promise<boolean> => {
    while (known(id)?.mode !== wish.mode || wish.agreedAt !== undefined) {
      const { mode } = wish;
      let problem: { error: unknown } | undefined;
      try {
        await change(id, mode);
      } catch (error) {
        problem = { error };
      }
      wish.agreedAt = problem ? undefined : (known(id)?.rev ?? 0);
      if (wish.mode === mode) {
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

  const send = (id: string, wish: Wish): Promise<boolean> => {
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
      if (!now || now.mode === wish.mode || now.rev > wish.agreedAt) drop(id);
    }
  };

  return {
    wish(memberIds, mode, settle = 0) {
      for (const id of memberIds) {
        const wish = wishes.get(id) ?? { mode };
        wish.mode = mode;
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
