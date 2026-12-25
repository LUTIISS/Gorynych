import { Archive, ArchiveRestore, Eraser, FolderInput, Trash2, Undo2 } from "lucide-react";
import { useMemo } from "react";
import type { Chat } from "@/api/types";
import type { MenuAction } from "@/components/ui/menu";
import { placeOf } from "@/lib/chats";
import { archiveMany, ask, removeMany, restoreMany } from "@/state/chat-actions";
import { useData } from "@/state/data";
import { text } from "@/text";
import { type Choosing, end } from "./state";

/** Those that are chosen, as they are now. One may have gone meanwhile, on another device. */
export function useChosen(choosing: Choosing | null): Chat[] {
  const chats = useData((data) => data.chats);
  return useMemo(() => {
    const ids = new Set(choosing?.ids);
    return chats.filter(({ id }) => ids.has(id));
  }, [chats, choosing?.ids]);
}

/** What can be done with all of them at once. It is over with it, except when there is still a question. */
export function actionsFor(chosen: readonly Chat[]): MenuAction[] {
  const words = text.actions;
  const all = [...chosen];
  const isIn = (place: ReturnType<typeof placeOf>) => all.length > 0 && all.every((chat) => placeOf(chat) === place);
  const at = (act: () => unknown) => () => {
    end();
    void act();
  };
  if (isIn("trash")) {
    return [
      { label: words.restore, icon: Undo2, run: at(() => restoreMany(all)) },
      { label: words.erase, icon: Eraser, run: () => ask({ kind: "eraseMany", chats: all }), danger: true },
    ];
  }
  return [
    { label: text.move.action, icon: FolderInput, run: () => ask({ kind: "move", chats: all }) },
    isIn("archive")
      ? { label: text.choosing.unarchive, icon: ArchiveRestore, run: at(() => archiveMany(all, false)) }
      : { label: words.archive, icon: Archive, run: at(() => archiveMany(all, true)) },
    { label: words.remove, icon: Trash2, run: () => removeMany(all), danger: true },
  ];
}
