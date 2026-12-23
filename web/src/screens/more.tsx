import { ChevronRight, Folder, type LucideIcon, MonitorSmartphone } from "lucide-react";
import { Link } from "wouter";
import { Screen } from "@/shell/screen";
import { useData } from "@/state/data";
import { text } from "@/text";

export function MoreScreen() {
  const projects = useData((data) => data.projects.length);
  return (
    <Screen title={text.nav.more}>
      <ul className="flex flex-col divide-y rounded-xl border bg-card">
        <Row href="/projects" icon={Folder} label={text.nav.projects} side={projects > 0 ? String(projects) : undefined} />
        <Row href="/devices" icon={MonitorSmartphone} label={text.nav.devices} />
      </ul>
    </Screen>
  );
}

function Row({ href, icon: Icon, label, side }: { href: string; icon: LucideIcon; label: string; side?: string }) {
  return (
    <li>
      <Link href={href} className="flex min-h-14 items-center gap-3 px-4">
        <Icon className="size-5 text-muted-foreground" />
        <span className="flex-1">{label}</span>
        <span className="text-muted-foreground tabular-nums">{side}</span>
        <ChevronRight className="size-4 text-muted-foreground" />
      </Link>
    </li>
  );
}
