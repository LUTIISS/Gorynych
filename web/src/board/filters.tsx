import { SearchField } from "@/components/ui/search-field";
import { Select } from "@/components/ui/select";
import { Tick } from "@/components/ui/tick";
import { lately } from "@/lib/chats";
import { accountName } from "@/lib/names";
import { useData } from "@/state/data";
import { text } from "@/text";
import type { BoardFilters } from "./columns";

/** Radix wants a value for every option, and "no matter which" is one of them. */
const ANY = "any";

interface FiltersProps {
  filters: BoardFilters;
  byProject: boolean;
  showsTasks: boolean;
  onWords(words: string): void;
  onChange(changes: Record<string, string | undefined>): void;
  /** On a phone there is one column at a time, and no rows in it. */
  narrow: boolean;
}

/** What the board shows. All of it is in the address, so a view can be kept and opened again. */
export function Filters({ filters, byProject, showsTasks, onWords, onChange, narrow }: FiltersProps) {
  const projects = useData((data) => data.projects);
  const accounts = useData((data) => data.accounts);
  const chats = useData((data) => data.chats);
  const choose = (name: string) => (value: string) => onChange({ [name]: value === ANY ? undefined : value });
  const words = text.board;
  return (
    <div role="search" aria-label={text.chats.filters} className="flex flex-wrap items-center gap-2">
      <SearchField
        label={words.find}
        value={filters.words ?? ""}
        onChange={onWords}
        className="basis-full md:max-w-60 md:min-w-40 md:flex-1 md:basis-auto"
      />
      <Select
        label={text.chats.project}
        value={filters.projectId ?? ANY}
        options={[
          { value: ANY, label: text.chats.allProjects },
          ...lately(projects, chats).map(({ id, name }) => ({ value: id, label: name })),
        ]}
        onChange={choose("project")}
        className="min-w-0 flex-1 md:w-44 md:flex-none"
      />
      <Select
        label={text.chats.account}
        value={filters.accountId ?? ANY}
        options={[
          { value: ANY, label: text.chats.allAccounts },
          ...accounts.map((account) => ({ value: account.id, label: accountName(account) })),
        ]}
        onChange={choose("account")}
        className="min-w-0 flex-1 md:w-44 md:flex-none"
      />
      <div className="flex gap-1 md:ms-1">
        {narrow ? null : (
          <Toggle label={words.byProject} on={byProject} onChange={(on) => onChange({ by: on ? "project" : undefined })} />
        )}
        <Toggle label={words.tasks} on={showsTasks} onChange={(on) => onChange({ tasks: on ? undefined : "off" })} />
      </div>
    </div>
  );
}

function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange(on: boolean): void }) {
  return (
    <label className="flex h-control cursor-pointer items-center gap-2 rounded-lg px-2 text-small text-soft-foreground transition-colors duration-150 hover:bg-hover hover:text-foreground">
      <Tick on={on} label={label} onChange={onChange} />
      {label}
    </label>
  );
}
