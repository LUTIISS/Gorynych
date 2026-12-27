import { Download, Undo2, Upload } from "lucide-react";
import { useState } from "react";
import type { Profile } from "@/api/types";
import { Failure } from "@/components/states";
import { Button } from "@/components/ui/button";
import { saidTime } from "@/copies/when";
import { useNow } from "@/lib/hooks";
import { useOverlay } from "@/lib/overlay";
import { allParts, isCounted } from "@/profile/choice";
import { GithubDays } from "@/profile/github-days";
import { Mirror } from "@/profile/mirror";
import { putBack, useProfile } from "@/profile/profile";
import { takenWords } from "@/profile/words";
import { readMode } from "@/state/new-chat";
import { useSetting } from "@/state/settings";
import { text } from "@/text";

const words = text.profile;

/** How one works, and all that makes the app one's own, to be taken along. */
export function ProfileSettings() {
  const { profile, problem, again } = useProfile();
  const overlay = useOverlay();
  const mode = useSetting("mode", (value) => (value === undefined ? undefined : readMode(value)));
  return (
    <>
      <p className="text-small text-muted-foreground">{words.lead}</p>
      {profile ? (
        <Mirror mirror={profile.mirror} mode={mode} />
      ) : problem !== undefined ? (
        <Failure title={text.common.failed} problem={problem} onRetry={again} />
      ) : (
        <div role="status" aria-label={text.common.loading} className="skeleton h-48 rounded-xl" />
      )}
      <GithubDays />
      {profile ? <Has profile={profile} /> : null}
      <div className="flex flex-wrap gap-2 max-sm:*:grow">
        <Button data-setting="save" onClick={() => overlay.open("profile-save")}>
          <Download />
          {words.save}
        </Button>
        <Button data-setting="take" variant="ghost" onClick={() => overlay.open("profile")}>
          <Upload />
          {words.take}
        </Button>
      </div>
      {profile?.taken ? <Taken taken={profile.taken} /> : null}
    </>
  );
}

function Has({ profile: { parts } }: { profile: Profile }) {
  const said = allParts.flatMap((part) => {
    const many = parts[part];
    if (!many) return [];
    const name = words.parts[part].toLowerCase();
    return [isCounted(part) ? `${name} ${many}` : name];
  });
  return (
    <div className="flex flex-col gap-1 text-small">
      <p className="text-soft-foreground">{said.length > 0 ? words.hasInside(said.join(", ")) : words.hasNothing}</p>
      <p className="text-muted-foreground">{words.hasNot}</p>
    </div>
  );
}

/** For as long as it can be put back. */
function Taken({ taken: { at, parts } }: { taken: NonNullable<Profile["taken"]> }) {
  const now = useNow();
  const [isBusy, setBusy] = useState(false);
  return (
    <div className="flex items-center gap-x-4 gap-y-2.5 rounded-xl border bg-card px-4 py-3 max-sm:flex-col max-sm:items-start">
      <p className="min-w-0 flex-1 text-small text-soft-foreground">{words.takenWhen(saidTime(at, now), takenWords(parts))}</p>
      <Button
        size="compact"
        disabled={isBusy}
        onClick={async () => {
          setBusy(true);
          await putBack();
          setBusy(false);
        }}
      >
        <Undo2 />
        {words.putBack}
      </Button>
    </div>
  );
}
