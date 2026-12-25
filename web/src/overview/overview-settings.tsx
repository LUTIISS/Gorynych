import { Switch } from "@/components/ui/switch";
import { agree, useAgreed } from "@/overview/brief";
import { useHasWriter, WriterChoice } from "@/overview/writer-choice";
import { Card, Line, Setting } from "@/settings/parts";
import { text } from "@/text";

/** Who writes about projects and chats, for the page of the settings. In which order the blocks stand is said where one sees them. */
export function OverviewSettings() {
  const words = text.setup;
  const hasWriter = useHasWriter();
  return (
    <>
      <p className="text-small text-pretty text-muted-foreground">{words.overviewLead}</p>
      <Card>
        <Setting id="writer" label={words.lines.writer} hint={words.writerHint}>
          {hasWriter ? (
            <div className="md:w-64">
              <WriterChoice />
            </div>
          ) : (
            <p className="text-small text-warning">{words.writerNobody}</p>
          )}
        </Setting>
        <Line id="lines" className="px-4 py-1.5">
          <Switch label={words.lines.linesOfChats} hint={words.linesHint} on={useAgreed()} onChange={agree} />
        </Line>
      </Card>
    </>
  );
}
