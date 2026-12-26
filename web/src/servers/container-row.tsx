import { Box, Play, RotateCw, ScrollText, Square } from "lucide-react";
import { useState } from "react";
import { readContainerLog, turnContainers } from "@/api/calls";
import type { Container, Containers, Project } from "@/api/types";
import { Button } from "@/components/ui/button";
import { type MenuGroups, MoreButton } from "@/components/ui/menu";
import { Ringed } from "@/components/ui/ringed";
import { Tip } from "@/components/ui/tooltip";
import { text } from "@/text";
import { groupsOf } from "./holds";
import { Facts, Line, Processor } from "./line";
import { Log } from "./log";
import { Part } from "./part";
import { Place } from "./place";
import { useDeed } from "./use-deed";

interface GroupsProps {
  project: Project;
  containers: Containers;
  onDone(): Promise<void>;
}

/** Of a project without Docker nobody reads anything about it. */
export function ContainerGroups({ project, containers, onDone }: GroupsProps) {
  const words = text.servers.docker;
  if (containers.docker !== "on") {
    if (!containers.hasCompose) return null;
    return (
      <Part title={words.title}>
        <p className="text-small text-muted-foreground">{containers.docker === "off" ? words.off : words.missing}</p>
      </Part>
    );
  }
  return groupsOf(containers).map((group) => <Group key={group.name ?? ""} project={project} group={group} onDone={onDone} />);
}

interface GroupProps {
  project: Project;
  group: ReturnType<typeof groupsOf>[number];
  onDone(): Promise<void>;
}

function Group({ project, group: { name, all }, onDone }: GroupProps) {
  const { isBusy, problem, run } = useDeed(onDone);
  const [turning, setTurning] = useState<string[]>([]);
  const words = text.servers;
  const running = all.filter(({ runs }) => runs);
  const isOn = running.length > 0;
  const title = name ? words.docker.of(name) : words.docker.title;
  const turn = (some: Container[], on: boolean, again = false) => {
    const ids = some.map(({ id }) => id);
    setTurning(ids);
    void run(() => turnContainers(project.id, ids, on, again));
  };
  return (
    <Part
      title={title}
      problem={problem}
      side={
        all.length > 1 ? (
          <Button
            variant="ghost"
            size="compact"
            disabled={isBusy}
            aria-label={isOn ? words.docker.stopAllOf(title) : words.docker.startAllOf(title)}
            onClick={() => turn(isOn ? running : all, !isOn)}
          >
            {isOn ? words.stopAll : words.docker.startAll}
          </Button>
        ) : null
      }
    >
      <ul>
        {all.map((one) => (
          <Row
            key={one.id}
            projectId={project.id}
            container={one}
            isTurning={isBusy && turning.includes(one.id)}
            isBusy={isBusy}
            onTurn={(on, again) => turn([one], on, again)}
          />
        ))}
      </ul>
    </Part>
  );
}

interface RowProps {
  projectId: string;
  container: Container;
  /** This one, and not only another of its group. */
  isTurning: boolean;
  isBusy: boolean;
  onTurn(on: boolean, again?: boolean): void;
}

function Row({ projectId, container, isTurning, isBusy, onTurn }: RowProps) {
  const { id, name, image, ports = [], runs, isIll, memory, processor } = container;
  const [showsLog, setShowsLog] = useState(false);
  const words = text.servers;
  const actions: MenuGroups = [
    [
      ...(runs && !isBusy ? [{ label: words.again, icon: RotateCw, run: () => onTurn(true, true) }] : []),
      { label: words.log, icon: ScrollText, run: () => setShowsLog(true) },
    ],
  ];
  return (
    <>
      <Line
        icon={Box}
        look={runs ? (isIll ? "ill" : "runs") : "rests"}
        isBusy={isTurning}
        name={name}
        about={image}
        memory={memory}
        buttons={
          <>
            <Tip label={runs ? words.stop : words.start}>
              <Ringed label={runs ? words.stopOf(name) : words.startOf(name)} icon={runs ? Square : Play} disabled={isBusy} onClick={() => onTurn(!runs)} />
            </Tip>
            <MoreButton label={words.more(name)} groups={actions} />
          </>
        }
      >
        <Facts>
          {isIll ? <span className="text-warning">{words.docker.ill}</span> : null}
          {runs ? ports.map((port) => <Place key={port} port={port} projectId={projectId} />) : <span>{words.docker.rests}</span>}
          <Processor share={processor} />
          <span className="min-w-0 truncate">{image}</span>
        </Facts>
      </Line>
      <Log open={showsLog} onClose={() => setShowsLog(false)} name={name} read={() => readContainerLog(projectId, id)} />
    </>
  );
}
