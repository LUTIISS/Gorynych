import { ChevronLeft, PanelRight, X } from "lucide-react";
import { Dialog } from "radix-ui";
import type { ReactNode } from "react";
import { useRoute } from "wouter";
import type { Chat, Project } from "@/api/types";
import { Broken } from "@/components/broken";
import { Side } from "@/components/side";
import { Message } from "@/components/states";
import { Button } from "@/components/ui/button";
import { leaveLineFirst, useFocusReturn } from "@/components/ui/dialog";
import { Tip } from "@/components/ui/tooltip";
import { SPACIOUS, TOUCH, useMedia, WIDE } from "@/lib/hooks";
import { later } from "@/lib/later";
import { useOverlay } from "@/lib/overlay";
import { isElsewhere } from "@/macs/mark";
import { openOverviewWindow } from "@/lib/windows";
import { ArrangeMenu } from "@/overview/arrange-menu";
import { arrange, type Face, NARROWEST, USUAL_WIDTH, useArrangement, WIDEST } from "@/overview/arrangement";
import { useBrief, write } from "@/overview/brief";
import type { Say } from "@/overview/context";
import { make, useDigest } from "@/overview/digest";
import { FaceSwitch } from "@/overview/face-switch";
import { Head, Made, Renew } from "@/overview/head";
import { bringBack, useIsOut } from "@/overview/own-window";
import { useSayInChat } from "@/overview/say";
import { AnswersFoot } from "@/overview/take-over";
import { useData } from "@/state/data";
import { letNoticeBe } from "@/state/notice";
import { PeopleOfChat } from "@/thread/people";
import { text } from "@/text";

const Overview = later(() => import("@/later/chat").then((file) => file.Overview));
const ChatFace = later(() => import("@/later/chat").then((file) => file.ChatFace));
const ServersFace = later(() => import("@/later/places").then((file) => file.ServersFace));

/** Of what the overview speaks here: the chat that is open, in a window of its own as well, and its project if it has one. */
interface Subject {
  chat: Chat;
  project: Project | undefined;
  face: Face;
}

function useSubject(): Subject | undefined {
  const [, inPage] = useRoute("/chat/:id");
  const [, alone] = useRoute("/w/:id");
  const id = (inPage ?? alone)?.id;
  // Of a chat on another Mac the overview is written there.
  const chat = useData((data) => (id && !isElsewhere(id) ? data.chats.find((one) => one.id === id) : undefined));
  const project = useData((data) => data.projects.find((one) => one.id === chat?.projectId));
  const { face } = useArrangement();
  return chat && { chat, project, face: project ? face : "chat" };
}

/**
 * Beside a chat, where there is room for both. It belongs to the frame of the page and not to the chat, so a walk from one
 * chat of a project to another leaves it as it is.
 */
export function OverviewPanel() {
  const subject = useSubject();
  const isSpacious = useMedia(SPACIOUS);
  const { shown, width } = useArrangement();
  const say = useSayInChat();
  if (!subject || !isSpacious || !shown) return null;
  return (
    <Side
      label={text.overview.title}
      widthLabel={text.overview.width}
      width={width}
      least={NARROWEST}
      most={WIDEST}
      onWidth={(width) => arrange({ width })}
      onUsual={() => arrange({ width: USUAL_WIDTH })}
    >
      <Broken key={keyOf(subject)} where="overview">
        <Face {...subject}>
          <Tip label={text.overview.hide}>
            <Button
              variant="ghost"
              size="icon"
              aria-label={text.overview.hide}
              onClick={() => arrange({ shown: false })}
              className="[&_svg]:size-4"
            >
              <X />
            </Button>
          </Tip>
        </Face>
        <Body {...subject} say={say} />
      </Broken>
    </Side>
  );
}

/** What is read in one of them, how far it is scrolled and what is unfolded there says nothing about another. */
const keyOf = ({ chat, project, face }: Subject) => (face === "chat" ? chat.id : `${face} ${project?.id}`);

interface FaceProps extends Subject {
  title?: ReactNode;
  before?: ReactNode;
  children: ReactNode;
}

/** The head of it: the faces, how fresh the one that is seen is, and what can be done with it. */
function Face({ face, title, ...props }: FaceProps) {
  const Side = { chat: OfChat, project: OfProject, servers: OfServers }[face];
  return <Side {...props} title={props.project ? <FaceSwitch face={face} /> : (title ?? <Title />)} />;
}

const Title = () => <h2 className="truncate text-title font-semibold">{text.overview.title}</h2>;

type SideProps = Omit<FaceProps, "face">;

function OfChat({ chat, title, before, children }: SideProps) {
  const { brief } = useBrief(chat.id);
  return (
    <Head title={title} before={before} below={<Made sheet={brief} instead={text.overview.title} />}>
      {chat.deletedAt ? null : <Renew sheet={brief} onRenew={() => void write(chat.id)} />}
      <ArrangeMenu face="chat" />
      {children}
    </Head>
  );
}

function OfProject({ project, title, before, children }: SideProps) {
  const { digest } = useDigest(project!.id);
  const isOut = useIsOut(project!.id);
  const toWindow = useToWindow(project!);
  if (isOut) {
    return (
      <Head title={title} before={before} below={<Made sheet={undefined} instead={project!.name} />}>
        {children}
      </Head>
    );
  }
  return (
    <Head title={title} before={before} below={<Made sheet={digest} instead={project!.name} />}>
      <Renew sheet={digest} onRenew={() => void make(project!.id)} />
      <ArrangeMenu toWindow={toWindow} />
      {children}
    </Head>
  );
}

function OfServers({ project, title, before, children }: SideProps) {
  return (
    <Head title={title} before={before} below={<p className="truncate text-small text-muted-foreground">{project!.name}</p>}>
      {children}
    </Head>
  );
}

interface BodyProps extends Subject {
  say: Say | undefined;
  leave?(then: () => void): void;
}

const scroller = "scroller quiet-scrollbar min-h-0 flex-1 pb-safe-bottom";

function Body({ chat, project, face, say, leave }: BodyProps) {
  if (face === "servers" && project) {
    return (
      <div className={scroller}>
        <ServersFace project={project} chat={chat} />
      </div>
    );
  }
  if (face === "project" && project) {
    return (
      <div className={scroller}>
        <OfThatProject project={project} say={say} />
      </div>
    );
  }
  return (
    <PeopleOfChat chat={chat}>
      <div className={scroller}>
        <ChatFace chat={chat} say={say} leave={leave} />
      </div>
      <AnswersFoot chat={chat} />
    </PeopleOfChat>
  );
}

/** While it lives in a window of its own it is not here as well. */
function OfThatProject({ project, say }: { project: Project; say: Say | undefined }) {
  const isOut = useIsOut(project.id);
  const words = text.overview;
  if (!isOut) return <Overview project={project} say={say} />;
  return (
    <div className="p-4">
      <Message
        title={words.isOut}
        action={
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => openOverviewWindow(project.id)}>{words.toWindow}</Button>
            <Button variant="ghost" onClick={() => bringBack(project.id)}>
              <PanelRight />
              {words.bringBack}
            </Button>
          </div>
        }
      />
    </div>
  );
}

/** Puts the overview into a window of its own, where there are windows and a mouse. */
function useToWindow(project: Project) {
  const touch = useMedia(TOUCH);
  const wide = useMedia(WIDE);
  if (touch || !wide) return undefined;
  return () => {
    openOverviewWindow(project.id);
    // From now on it is seen there, and here there is room for the other one.
    arrange({ face: "chat" });
  };
}

/** Where there is no room beside the chat it lies over it, and on a phone it takes the whole screen. It has an address. */
export function OverviewDrawer() {
  const subject = useSubject();
  const isSpacious = useMedia(SPACIOUS);
  const { name, close } = useOverlay();
  const open = name === "overview" && !isSpacious && subject !== undefined;
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && close()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-x-0 top-app-top flex h-app justify-end bg-veil data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in">
          {subject ? <DrawerContent {...subject} /> : null}
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function DrawerContent(subject: Subject) {
  const wide = useMedia(WIDE);
  const { width } = useArrangement();
  const { leave } = useOverlay();
  const say = useSayInChat(leave);
  const returnFocus = useFocusReturn();
  return (
    <Dialog.Content
      data-drawer
      aria-describedby={undefined}
      style={{ width: wide ? width : undefined }}
      onOpenAutoFocus={(event) => {
        // Otherwise the first thing in focus would be the button that closes what has just been opened.
        event.preventDefault();
        if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus();
      }}
      onCloseAutoFocus={returnFocus}
      onInteractOutside={letNoticeBe}
      onEscapeKeyDown={leaveLineFirst}
      className="flex h-full w-full flex-col bg-sidebar shadow-soft outline-none data-[state=closed]:animate-aside-out data-[state=open]:animate-aside-in md:w-auto md:border-s"
    >
      <Dialog.Title className="sr-only">{text.overview.title}</Dialog.Title>
      <Broken key={keyOf(subject)} where="overview">
        <Face
          {...subject}
          before={
            <Dialog.Close asChild>
              <Button data-before variant="ghost" size="icon" aria-label={text.common.back} className="md:hidden">
                <ChevronLeft />
              </Button>
            </Dialog.Close>
          }
        >
          <Dialog.Close asChild>
            <Button variant="ghost" size="icon" aria-label={text.common.close} className="max-md:hidden [&_svg]:size-4">
              <X />
            </Button>
          </Dialog.Close>
        </Face>
        <Body {...subject} say={say} leave={leave} />
      </Broken>
    </Dialog.Content>
  );
}
