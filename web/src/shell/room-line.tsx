import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { sizeText } from "@/lib/size";
import { useData } from "@/state/data";
import { createStore, useStore } from "@/state/store";
import { text } from "@/text";

/** The person has read it and has put it away. A disk that is full is told all the same. */
const isRead = createStore(false);

/** Over the field, because the next word is what would not be saved any more. */
export function RoomLine() {
  const room = useData((data) => data.room);
  const wasRead = useStore(isRead, (is) => is);
  if (!room) return null;
  const isFull = room.waiting > 0;
  if (!isFull && wasRead) return null;
  return (
    <div
      role={isFull ? "alert" : "status"}
      className="flex items-center gap-2 rounded-xl bg-warning-tint py-1 ps-3.5 pe-1 text-small text-warning"
    >
      <p className="min-w-0 flex-1 py-1.5 text-pretty">
        {isFull ? text.room.waiting(room.waiting) : text.room.little(sizeText(room.left))}
      </p>
      {isFull ? null : (
        <Button
          variant="ghost"
          size="icon"
          className="text-warning [&_svg]:size-4"
          aria-label={text.common.close}
          onClick={() => isRead.set(true)}
        >
          <X />
        </Button>
      )}
    </div>
  );
}
