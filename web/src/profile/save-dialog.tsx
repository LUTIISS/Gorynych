import { Download } from "lucide-react";
import { useState } from "react";
import type { ProfilePart } from "@/api/types";
import { Failure, SkeletonRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Tick } from "@/components/ui/tick";
import { allParts, isCounted } from "@/profile/choice";
import { saveProfile, useProfile } from "@/profile/profile";
import { text } from "@/text";

const words = text.profile;

/** Everything goes into the file until the person leaves something out. */
export function ProfileSaveDialog({ open, onClose }: { open: boolean; onClose(): void }) {
  return (
    <Dialog open={open} onClose={onClose} title={words.save} description={words.saveText}>
      <Content onClose={onClose} />
    </Dialog>
  );
}

function Content({ onClose }: { onClose(): void }) {
  const { profile, problem, again } = useProfile();
  const [without, setWithout] = useState<readonly ProfilePart[]>([]);
  const [isBusy, setBusy] = useState(false);
  if (problem !== undefined) return <Failure title={text.common.failed} problem={problem} onRetry={again} />;
  if (!profile) return <SkeletonRows count={4} className="h-11" />;
  const there = allParts.filter((part) => profile.parts[part]);
  return (
    <div className="flex flex-col gap-4">
      <ul aria-label={words.has} className="divide-y rounded-xl border">
        {there.map((part) => (
          <li key={part} className="relative flex min-h-control items-center gap-3 px-3.5 py-2 transition-colors duration-150 hover:bg-hover">
            <Tick
              on={!without.includes(part)}
              label={words.parts[part]}
              onChange={(on) => setWithout(on ? without.filter((other) => other !== part) : [...without, part])}
            />
            <span aria-hidden="true" className="min-w-0 flex-1">
              {words.parts[part]}
              {part === "allowed" ? <span className="block text-small text-muted-foreground">{words.allowedOut}</span> : null}
            </span>
            {isCounted(part) ? <span className="text-small text-muted-foreground tabular-nums">{profile.parts[part]}</span> : null}
          </li>
        ))}
      </ul>
      {profile.held ? <p className="rounded-lg bg-warning-tint px-3 py-2 text-small text-warning wrap-anywhere">{words.held(profile.held)}</p> : null}
      <p className="text-small text-muted-foreground">
        {words.hasNot} {words.beside}
      </p>
      <Button
        variant="primary"
        disabled={isBusy || without.length === there.length}
        className="md:self-start"
        onClick={async () => {
          setBusy(true);
          await saveProfile(without);
          onClose();
        }}
      >
        <Download />
        {words.saveFile}
      </Button>
    </div>
  );
}
