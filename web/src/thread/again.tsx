import { RotateCw } from "lucide-react";
import { useState } from "react";
import { takeUp } from "@/api/calls";
import { problemText } from "@/api/request";
import { Button } from "@/components/ui/button";
import { showNotice } from "@/state/notice";
import { useWay } from "@/messages/looking";
import { usePeople } from "@/thread/people";
import { brokenOff, type Lane, type Round, type Thread } from "@/thread/rounds";
import { text } from "@/text";

type Left = NonNullable<ReturnType<typeof brokenOff>>;

/** Those of a round whose answer can be taken up, with what there is of it. Whoever has left the chat cannot. */
export function useBroken(thread: Thread, round: Round) {
  const { member, chat } = usePeople();
  // In another version the Mac would take up the last answer of the one that counts.
  const isHere = useWay(chat.id) === undefined && !chat.deletedAt;
  return (lane: Lane): Left | undefined =>
    isHere && member(lane.memberId)?.state === "idle" ? brokenOff(thread, round, lane) : undefined;
}

interface AgainProps {
  memberId: string;
  left: Left;
  /** Beside something that is no mistake. */
  quiet: boolean;
}

export function Again({ memberId, left, quiet }: AgainProps) {
  const { name } = usePeople();
  const [asked, goOn] = useTakingUp([memberId]);
  const words = left === "some" ? text.member.goOn : text.member.again;
  return (
    <Button
      size="compact"
      variant={quiet ? "ghost" : "secondary"}
      disabled={asked}
      onClick={goOn}
      aria-label={text.member.forOne(words, name(memberId))}
    >
      <RotateCw />
      {words}
    </Button>
  );
}

/** After a restart several have broken off at once, and nobody wants to press for each of them. */
export function AgainAll({ thread, round }: { thread: Thread; round: Round }) {
  const broken = useBroken(thread, round);
  const left = round.lanes.flatMap((lane) => broken(lane) ?? []);
  const [asked, goOn] = useTakingUp(round.lanes.filter(broken).map(({ memberId }) => memberId));
  if (left.length < 2) return null;
  return (
    <div className="flex">
      <Button size="compact" disabled={asked} onClick={goOn}>
        <RotateCw />
        {left.includes("some") ? text.member.goOnAll : text.member.againAll}
      </Button>
    </div>
  );
}

function useTakingUp(memberIds: string[]) {
  const { name } = usePeople();
  const [asked, setAsked] = useState(false);
  const one = async (memberId: string) => {
    try {
      await takeUp(memberId);
      return true;
    } catch (error) {
      showNotice(text.member.againFailed(name(memberId), problemText(error)));
      return false;
    }
  };
  const goOn = async () => {
    setAsked(true);
    const went = await Promise.all(memberIds.map(one));
    // Where it went well the button goes away by itself.
    if (went.includes(false)) setAsked(false);
  };
  return [asked, goOn] as const;
}
