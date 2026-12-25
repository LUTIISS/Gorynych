import { ArrowDown, ArrowUp, LayoutList } from "lucide-react";
import { Popover } from "radix-ui";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Labelled } from "@/components/ui/labelled";
import { menuPanel } from "@/components/ui/menu";
import { type Option, Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tick } from "@/components/ui/tick";
import { cn } from "@/lib/cn";
import { accountLabel } from "@/lib/names";
import { keepOff } from "@/lib/windows";
import { allBlocks, arrange, type BlockId, type Face, moved, useArrangement, without } from "@/overview/arrangement";
import { agree, useAgreed } from "@/overview/brief";
import { type Chosen, readChosen, usualWriter, writerName } from "@/overview/writer";
import { useData } from "@/state/data";
import { setSettings, useSetting } from "@/state/settings";
import { providerNames, text } from "@/text";

/**
 * What the overview consists of and in which order, and who writes it: the same for every project. The one of a chat has always
 * the same order, and is written by itself or only when somebody asks.
 */
export function ArrangeMenu({ face = "project" }: { face?: Face }) {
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
          <WriterChoice />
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

/** The select cannot hold an empty value. No id of an account or a model has a line break in it. */
const USUAL = "\n";
const asValue = ({ account, model = "" }: Chosen) => `${account}\n${model}`;

/** Any model of any subscription that is signed in. The lightest one is asked unless the person wants another. */
function WriterChoice() {
  const accounts = useData((data) => data.accounts);
  const value = useSetting("digest", (value) => value);
  const chosen = readChosen(value);
  const usual = usualWriter(accounts);
  if (!usual) return null;
  const words = text.overview;
  const options: Option[] = accounts
    .filter(({ status }) => status === "ready")
    .flatMap(({ id, provider, name, models }) =>
      models.map((model) => ({
        value: asValue({ account: id, model: model.id }),
        label: `${providerNames[provider]} ${model.name}`,
        hint: accountLabel({ provider, accountName: name }),
      })),
    );
  const current = chosen && asValue(chosen);
  return (
    <div className="border-t p-2.5 pt-2">
      <Labelled label={words.writer}>
        <Select
          label={words.writer}
          value={options.some((option) => option.value === current) ? current : USUAL}
          options={[{ value: USUAL, label: words.writerUsual, hint: writerName(usual) }, ...options]}
          onChange={(next) => {
            const [account, model] = next.split("\n");
            void setSettings({ digest: next === USUAL ? null : { account, model } });
          }}
        />
      </Labelled>
    </div>
  );
}
