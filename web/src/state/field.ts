import { useEffect, useLayoutEffect, useRef } from "react";
import { createStore, useStore } from "./store";

/** `to`: the member that they are meant for, if it is only one. `inLine`: they go on with the line and begin none of their own. */
type Take = (words: string, to?: string, inLine?: boolean) => void;

interface Field {
  take: Take;
}

/** Fields for a message that are on the page right now. The last one that has come is the one in front. */
const fields = createStore<readonly Field[]>([]);

/** Offers the field of this component to the rest of the page: words from elsewhere can be put into it. */
export function useTakesWords(take: Take | undefined) {
  const latest = useRef(take);
  useLayoutEffect(() => {
    latest.current = take;
  });
  const able = take !== undefined;
  useEffect(() => {
    if (!able) return;
    const field: Field = { take: (...words) => latest.current?.(...words) };
    fields.set([...fields.get(), field]);
    return () => fields.set(fields.get().filter((other) => other !== field));
  }, [able]);
}

export const useHasField = () => useStore(fields, (all) => all.length > 0);

export const intoField: Take = (...words) => fields.get().at(-1)?.take(...words);
