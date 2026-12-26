import { AppWindow, ArrowDown, ArrowUp, LayoutList } from "lucide-react";
import { Popover } from "radix-ui";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Labelled } from "@/components/ui/labelled";
import { menuItem, menuPanel } from "@/components/ui/menu";
import { Switch } from "@/components/ui/switch";
import { Tick } from "@/components/ui/tick";
import { cn } from "@/lib/cn";
import { keepOff } from "@/lib/windows";
import { allBlocks, arrange, type BlockId, type Face, moved, useArrangement, without } from "@/overview/arrangement";
import { agree, useAgreed } from "@/overview/brief";
import { useHasWriter, WriterChoice } from "@/overview/writer-choice";
import { text } from "@/text";

interface ArrangeMenuProps {
  face?: Face;
  /** Puts it into a window of its own, where that is possible. */
  toWindow?(): void;
}

/**
 * What the overview consists of and in which order, and who writes it: the same for every project. The one of a chat has always
 * the same order, and is written by itself or only when somebody asks.
 */
export function ArrangeMenu({ face = "project", toWindow }: ArrangeMenuProps) {
  const words = text.overview;
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <Button variant="ghost" size="icon" aria-label={words.menu} title={words.menu} className="[&_svg]:size-4">
          <LayoutList />
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          aria-label={words.menu}
          align="end"
          sideOffset={4}
          collisionPadding={keepOff(8)}
          className={cn(menuPanel, "w-80 p-0 outline-none")}
        >
          {face === "project" ? <Blocks /> : <ByItself />}
          {toWindow ? (
            <div className="border-t p-1">
              <Popover.Close onClick={toWindow} className={cn(menuItem, "w-full hover:bg-hover focus-visible:bg-hover")}>
                <AppWindow />
                {text.windows.open}
              </Popover.Close>
            </div>
          ) : null}
          <Writer />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function ByItself() {
  const words = text.overview.chat;
  return (
    <div className="px-2.5 py-1.5">
      <Switch label={words.byItself} hint={words.byItselfHint} on={useAgreed()} onChange={agree} />
    </div>
  );
}

function Blocks() {
  const { order, hidden } = useArrangement();
  const list = useRef<HTMLUListElement>(null);
  const [last, setLast] = useState<{ id: BlockId; way: "up" | "down" }>();
  const words = text.overview;
  const isUsual = hidden.length === 0 && order.every((id, place) => id === allBlocks[place]);

  // The row has gone to another place, and the hand on the keyboard goes along.
  useEffect(() => {
    if (!last) return;
    const button = (way: string) =>
      list.current?.querySelector<HTMLButtonElement>(`[data-id=${last.id}] [data-way=${way}]:enabled`);
    (button(last.way) ?? button(last.way === "up" ? "down" : "up"))?.focus();
  }, [last]);

  const move = (id: BlockId, way: "up" | "down") => {
    arrange({ order: moved(order, id, way === "up" ? -1 : 1) });
    setLast({ id, way });
  };

  return (
    <div className="p-1">
      <ul ref={list} aria-label={words.arrange}>
        {order.map((id, place) => {
          const name = words.blocks[id];
          const isShown = !hidden.includes(id);
          return (
            <li key={id} data-id={id} className="flex min-h-control items-center rounded-md hover:bg-hover">
              <label className="flex min-h-control min-w-0 flex-1 cursor-pointer items-center gap-2.5 ps-2.5">
                <Tick
                  on={isShown}
                  label={name}
                  onChange={(on) => arrange({ hidden: on ? without(hidden, id) : [...hidden, id] })}
                />
                <span className={cn("min-w-0 truncate", !isShown && "text-muted-foreground")}>{name}</span>
              </label>
              <Button
                variant="ghost"
                size="icon"
                data-way="up"
                disabled={place === 0}
                aria-label={words.up(name)}
                onClick={() => move(id, "up")}
                className="size-8 pointer-coarse:size-control [&_svg]:size-3.5"
              >
                <ArrowUp />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                data-way="down"
                disabled={place === order.length - 1}
                aria-label={words.down(name)}
                onClick={() => move(id, "down")}
                className="size-8 pointer-coarse:size-control [&_svg]:size-3.5"
              >
                <ArrowDown />
              </Button>
            </li>
          );
        })}
      </ul>
      {isUsual ? null : (
        <Button
          variant="ghost"
          size="compact"
          onClick={() => arrange({ order: [...allBlocks], hidden: [] })}
          className="w-full justify-start px-2.5 font-normal"
        >
          {words.asUsual}
        </Button>
      )}
    </div>
  );
}

/** The same choice as in the settings: here one is when one wonders who has written this. */
function Writer() {
  if (!useHasWriter()) return null;
  return (
    <div className="border-t p-2.5 pt-2">
      <Labelled label={text.overview.writer}>
        <WriterChoice />
      </Labelled>
    </div>
  );
}
