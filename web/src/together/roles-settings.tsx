import { ChevronRight, Plus } from "lucide-react";
import { useState } from "react";
import type { Role } from "@/api/types";
import { modeIcons } from "@/components/mode-button";
import { Button } from "@/components/ui/button";
import { useData } from "@/state/data";
import { RoleDialog } from "@/together/role-dialog";
import { gistOf } from "@/together/roles";
import { modeShortNames, text } from "@/text";

/** All parts there are, for the page of the settings. */
export function RolesSettings() {
  const roles = useData((data) => data.roles);
  const [open, setOpen] = useState<Role | "new">();
  // The words stay while the dialog fades away.
  const [shown, setShown] = useState<Role>();
  const show = (role?: Role) => {
    setShown(role);
    setOpen(role ?? "new");
  };
  return (
    <>
      <p className="text-small text-muted-foreground">{text.roles.lead}</p>
      {roles.length > 0 ? (
        <ul aria-label={text.roles.title} className="divide-y rounded-xl border bg-card">
          {roles.map((role) => (
            <li key={role.id}>
              <RoleLine role={role} onOpen={() => show(role)} />
            </li>
          ))}
        </ul>
      ) : null}
      <Button className="self-start" onClick={() => show()}>
        <Plus />
        {text.roles.add}
      </Button>
      <RoleDialog open={open !== undefined} role={shown} onClose={() => setOpen(undefined)} />
    </>
  );
}

function RoleLine({ role, onOpen }: { role: Role; onOpen(): void }) {
  const Icon = role.mode && modeIcons[role.mode];
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full items-center gap-3 px-4 py-3 text-start transition-colors duration-150 hover:bg-hover"
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{role.name}</span>
        <span className="mt-0.5 block truncate text-small text-muted-foreground">{gistOf(role.words)}</span>
      </span>
      {role.mode && Icon ? (
        <span className="flex shrink-0 items-center gap-1.5 text-small text-muted-foreground">
          <Icon className="size-4" />
          <span className="max-sm:sr-only">{modeShortNames[role.mode]}</span>
        </span>
      ) : null}
      <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
    </button>
  );
}
