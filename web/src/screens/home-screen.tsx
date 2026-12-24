import { Share, SquarePlus } from "lucide-react";
import type { ReactNode } from "react";
import { Step } from "@/components/step";
import { Button } from "@/components/ui/button";
import { Calm } from "@/screens/calm";
import { allSteps } from "@/screens/new-key";
import { Logo } from "@/shell/sidebar";
import { welcome } from "@/state/welcome";
import { text } from "@/text";

/** The phone is connected. As an app the page gets the whole screen and may send news, and iOS lets nobody do it but the person. */
export function HomeScreenStep() {
  const words = text.homeScreen;
  return (
    <Calm step={text.connect.step(3, allSteps())} title={words.title} lead={words.text}>
      <HowToInstall />
      <Button onClick={() => welcome.set(false)}>{words.later}</Button>
    </Calm>
  );
}

/** The signs are those of iOS, because that is what one looks for. */
export function HowToInstall() {
  const words = text.homeScreen;
  return (
    <ol className="flex flex-col gap-5">
      <Step number={1} title={<Signed sign={<Share />}>{words.share}</Signed>}>
        <Hint>{words.shareText}</Hint>
      </Step>
      <Step number={2} title={<Signed sign={<SquarePlus />}>{words.add}</Signed>}>
        <Hint>{words.addText}</Hint>
      </Step>
      <Step number={3} title={<Signed sign={<Logo />}>{words.open}</Signed>}>
        <Hint>{words.openText}</Hint>
      </Step>
    </ol>
  );
}

function Signed({ sign, children }: { sign: ReactNode; children: string }) {
  return (
    <span className="flex items-start justify-between gap-3">
      {children}
      <span aria-hidden="true" className="shrink-0 [&_svg]:size-6">
        {sign}
      </span>
    </span>
  );
}

function Hint({ children }: { children: string }) {
  return <p className="-mt-2 pe-9 text-small text-muted-foreground">{children}</p>;
}
