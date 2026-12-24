import { ChevronRight } from "lucide-react";
import { useId, useState } from "react";
import type { OpenedSkill } from "@/api/types";
import { Field } from "@/components/ui/field";
import { cn } from "@/lib/cn";
import { linesOf } from "@/library/desk";
import { GrowingArea } from "@/library/growing-area";
import { partsOf, withBody, withHead, withValue } from "@/library/head";
import { desk, keyOf, useDraft } from "@/library/shelf";
import { text } from "@/text";

/** Words are written here and not read. On a touch screen they are never smaller than 16 px, or iOS would zoom in. */
const written = "font-mono text-field pointer-fine:text-small pointer-fine:leading-5";

interface EditorProps {
  opened: OpenedSkill;
  place?: string;
}

/** The text of a skill, with its name and description as fields of their own. All of them write into the same text. */
export function Editor({ opened, place }: EditorProps) {
  const key = keyOf(opened.skill.id, place);
  const draft = useDraft(key);
  const original = linesOf(opened.text);
  const { name = "", description = "", head, others, body } = partsOf(draft?.text ?? original);
  const edit = (change: (text: string) => string) => desk.edit(key, opened, change);
  const words = text.library;
  return (
    <div data-kept className="flex flex-col gap-4">
      {/* A command is called by the name of its file */}
      {opened.skill.command ? null : (
        <Field
          label={words.name}
          value={name}
          onChange={({ target }) => edit((text) => withValue(text, "name", target.value, original))}
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
        />
      )}
      <GrowingArea
        label={words.description}
        value={description}
        onChange={(value) => edit((text) => withValue(text, "description", value, original))}
        className="text-field pointer-fine:text-body"
      />
      {head !== undefined ? (
        <Head others={others}>
          <GrowingArea
            label={words.head}
            value={head}
            onChange={(value) => edit((text) => withHead(text, value))}
            spellCheck={false}
            className={written}
          />
        </Head>
      ) : null}
      <GrowingArea
        label={words.body}
        value={body}
        onChange={(value) => edit((text) => withBody(text, value))}
        spellCheck={false}
        className={cn(written, "min-h-60")}
      />
    </div>
  );
}

/** What else the programs read there is rarely needed, so it is one line until somebody opens it. */
function Head({ others, children }: { others: string[]; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const words = text.library;
  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
        className="-mx-1.5 flex min-h-control min-w-0 items-center gap-2 rounded-md px-1.5 text-start text-small text-muted-foreground transition-colors duration-150 hover:bg-hover hover:text-foreground"
      >
        <ChevronRight className={cn("size-4 shrink-0 transition-transform duration-150", open && "rotate-90")} />
        <span className="min-w-0 truncate">{others.length > 0 ? words.headOthers(others) : words.head}</span>
      </button>
      {open ? <div id={id}>{children}</div> : null}
    </div>
  );
}
