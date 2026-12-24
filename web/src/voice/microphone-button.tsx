import { Check, Mic } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { Button } from "@/components/ui/button";
import { menuItem, menuPanel } from "@/components/ui/menu";
import { cn } from "@/lib/cn";
import { TOUCH } from "@/lib/hooks";
import { keepOff } from "@/lib/windows";
import { text } from "@/text";
import { wantMicrophone } from "./microphones";
import { backToTheField } from "./speech";
import { useMicrophones } from "./use-microphones";

interface MicrophoneButtonProps {
  name: string;
  /** Then another one is wanted more than ever. */
  isMute: boolean;
}

/** Which microphone listens, and the others to choose from. The recording goes on with the one that is chosen. */
export function MicrophoneButton({ name, isMute }: MicrophoneButtonProps) {
  const { wanted, choices } = useMicrophones();
  const words = text.voice.microphone;
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button
          variant={isMute ? "secondary" : "ghost"}
          size="compact"
          aria-label={words.button(name)}
          title={name}
          className="max-w-2/5 min-w-control shrink gap-1.5 px-2.5 @max-md:-ms-2 @max-md:px-2"
        >
          {/* On a phone there is room for one of them, and in the smallest window only for the picture. */}
          <Mic className="@xs:@max-md:hidden" />
          <span className="truncate @max-xs:hidden">{name}</span>
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          side="top"
          align="start"
          sideOffset={8}
          collisionPadding={keepOff(8)}
          // Enter ends the recording again. A touch screen has a button for that, and no focus in the field.
          onCloseAutoFocus={(event) => {
            if (matchMedia(TOUCH).matches) return;
            event.preventDefault();
            backToTheField();
          }}
          className={cn(menuPanel, "w-80")}
        >
          <DropdownMenu.RadioGroup value={wanted} onValueChange={(next) => void wantMicrophone(next)} aria-label={words.title}>
            {choices.map((one) => (
              <DropdownMenu.RadioItem key={one.name} value={one.name} className={cn(menuItem, "py-1.5")}>
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{one.label}</span>
                  {one.isAway ? <span className="block text-muted-foreground">{words.away}</span> : null}
                </span>
                <DropdownMenu.ItemIndicator>
                  <Check />
                </DropdownMenu.ItemIndicator>
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
