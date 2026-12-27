import { Dialog } from "radix-ui";
import { type ReactNode, useEffect, useState } from "react";
import { Link, useLocation, useRoute, useSearch } from "wouter";
import { Broken, CopyDetails } from "@/components/broken";
import { Edge, usePull } from "@/components/side";
import { Button } from "@/components/ui/button";
import { useFocusReturn } from "@/components/ui/dialog";
import { GuestLine } from "@/entrance/guest-line";
import { waiting } from "@/lib/chats";
import { ROOMY, useMedia, WIDE } from "@/lib/hooks";
import { later } from "@/lib/later";
import { chatAddress, openChatWindow } from "@/lib/windows";
import { FallLine } from "@/falls/fall-line";
import { useFresh } from "@/fresh/use-fresh";
import { NetLine } from "@/net/net-line";
import { useSwitchNet } from "@/net/switch";
import { callListBack, useRoomForPaper } from "@/papers/here";
import { Rail, Sidebar } from "@/shell/sidebar";
import { keepSidebarWidth, USUAL_WIDTH, useSidebarWidth } from "@/shell/sidebar-width";
import { TabBar } from "@/shell/tab-bar";
import { useData } from "@/state/data";
import { here, projectAt } from "@/state/here";
import { keepList } from "@/state/lists";
import { showNotice } from "@/state/notice";
import { useWalkKeys } from "./walk-keys";
import { useShortcut } from "@/state/shortcuts";
import { collapsed } from "@/state/sidebar";
import { useStore } from "@/state/store";
import type { Trouble } from "@/state/trouble";
import { lastOne, neighbour, nextNeeding } from "@/state/walk";
import { type Called, nextAskHere } from "@/thread/asks-by-keys";
import { text } from "@/text";

/** It stands beside the chat, and comes with it. */
const BesideChat = later(() => import("@/later/chat").then((file) => file.BesideChat));

/** The frame around every page. On a phone a chat or a skill takes the whole screen, and the tabs stay with the lists. */
export function Shell({ children }: { children: ReactNode }) {
  const wide = useMedia(WIDE);
  const roomy = useMedia(ROOMY);
  const [path] = useLocation();
  const folded = useStore(collapsed, (value) => value);
  const { isCrowded, isMade } = useRoomForPaper();
  const hasRoom = roomy && !isCrowded;
  const isFolded = folded || isMade;
  const turnSidebar = () => {
    callListBack();
    collapsed.set(!isFolded);
  };
  const inside = path.startsWith("/chat/") || path === "/new" || path.startsWith("/skills/");
  const search = useSearch();
  const project = useData((state) => projectAt(`${path}?${search}`, state.chats));
  useEffect(() => {
    if (project) here.set(project);
  }, [project]);
  useEffect(() => keepList(path, search), [path, search]);

  // A chat, an overview or a file alone: no sidebar, no tabs, no way to other places.
  if (/^\/[wof]\//.test(path)) {
    return (
      <div className="fixed inset-x-0 top-app-top isolate flex h-app ps-safe-left pe-safe-right">
        <div className="flex min-w-0 flex-1 flex-col">
          <NetLine />
          <FallLine />
          <main className="flex min-h-0 flex-1 flex-col">{children}</main>
        </div>
        <BesideChat />
      </div>
    );
  }

  return (
    <div className="fixed inset-x-0 top-app-top isolate flex h-app">
      <Keyboard onSidebar={hasRoom ? turnSidebar : undefined} />
      <Fresh />
      {wide ? (
        <div className="shrink-0 border-e bg-sidebar ps-safe-left">
          <Broken where="sidebar" instead={(trouble, again) => <BrokenSidebar trouble={trouble} onAgain={again} />}>
            {hasRoom && !isFolded ? (
              <PulledSidebar onCollapse={turnSidebar} />
            ) : (
              <FoldedSidebar onExpand={hasRoom ? turnSidebar : undefined} />
            )}
          </Broken>
        </div>
      ) : null}
      <div data-beside-list={wide || undefined} className="flex min-w-0 flex-1 flex-col pe-safe-right">
        <GuestLine />
        <NetLine />
        <FallLine />
        <main className="flex min-h-0 flex-1 flex-col">{children}</main>
        {wide || inside ? null : <TabBar />}
      </div>
      <Broken where="beside" instead={() => null}>
        <BesideChat />
      </Broken>
    </div>
  );
}

/** The ways that are left: to all chats, and to a new one. */
function BrokenSidebar({ trouble, onAgain }: { trouble: Trouble; onAgain(): void }) {
  return (
    <nav aria-label={text.nav.label} className="flex w-70 flex-col items-stretch gap-2 p-3 pt-10">
      <p role="alert" className="pb-1 text-soft-foreground">
        {text.page.listBroken}
      </p>
      <Button asChild variant="primary">
        <Link href="/chats">{text.nav.chats}</Link>
      </Button>
      <Button asChild>
        <Link href="/new">{text.nav.newChat}</Link>
      </Button>
      <Button onClick={onAgain}>{text.common.retry}</Button>
      <CopyDetails trouble={trouble} />
    </nav>
  );
}

/** Not in a window that holds one chat alone. */
function Fresh() {
  useFresh();
  return null;
}

/** The keys that lead from one chat to another, and the one that makes room for a chat. */
function Keyboard({ onSidebar }: { onSidebar: (() => void) | undefined }) {
  const [, navigate] = useLocation();
  const [, open] = useRoute("/chat/:id");
  const go = (by: 1 | -1, isRound: boolean) => {
    const chat = neighbour(open?.id, by, isRound);
    if (chat) navigate(chatAddress(chat.id));
  };
  const walk = (by: 1 | -1) => () => go(by, true);
  useWalkKeys((by) => go(by, false));
  useShortcut("needs-me", () => {
    if (nextAskHere.get()?.()) return;
    const chat = nextNeeding(open?.id);
    if (!chat) return showNotice(text.keys.nobodyWaits);
    // Whoever waits there is answered with the keys as well.
    const called: Called = { ask: waiting(chat).length > 0 };
    navigate(chatAddress(chat.id), { state: called });
  });
  useShortcut("next-chat", walk(1));
  useShortcut("previous-chat", walk(-1));
  useShortcut("sidebar", onSidebar);
  useShortcut("net", useSwitchNet());
  useEffect(() => {
    // From the menu of the app (apps/mac/src/app.rs), which opens the window by itself when there is a chat.
    const tell = () => {
      const last = lastOne();
      showNotice(text.keys.noChat, last && { label: text.keys.lastChat, run: () => openChatWindow(last.id) });
    };
    window.addEventListener("gorynych:no-chat-to-detach", tell);
    return () => window.removeEventListener("gorynych:no-chat-to-detach", tell);
  }, []);
  return null;
}

/** Of similar titles only the ends differ, so whoever needs more of them pulls the list wider. */
function PulledSidebar({ onCollapse }: { onCollapse(): void }) {
  const { width: kept, most } = useSidebarWidth();
  const { width, edge } = usePull({
    width: kept,
    least: USUAL_WIDTH,
    most,
    grows: "right",
    onWidth: keepSidebarWidth,
    onUsual: () => keepSidebarWidth(USUAL_WIDTH),
  });
  return (
    <div style={{ width }} className="relative h-full">
      <Sidebar onCollapse={onCollapse}>
        {/* It is met from the page rather than from the list, where the scrollbar is. The line stands where the list ends */}
        <Edge {...edge} aria-label={text.nav.sidebarWidth} className="-end-2 w-2.75 [--line:0.1875rem]" />
      </Sidebar>
    </div>
  );
}

/** Where the whole sidebar would leave too little for the chat, it slides over it for a moment. */
function FoldedSidebar({ onExpand }: { onExpand?: () => void }) {
  const [open, setOpen] = useState(false);
  const [path] = useLocation();
  useEffect(() => setOpen(false), [path]);
  useShortcut("sidebar", onExpand ? undefined : () => setOpen((now) => !now));

  return (
    <>
      <Rail onExpand={onExpand ?? (() => setOpen(true))} />
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-x-0 top-app-top flex h-app bg-veil data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in">
            <Drawer onClose={() => setOpen(false)} />
          </Dialog.Overlay>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}

function Drawer({ onClose }: { onClose(): void }) {
  const returnFocus = useFocusReturn();
  const { width } = useSidebarWidth();
  return (
    <Dialog.Content
      data-drawer
      aria-describedby={undefined}
      onCloseAutoFocus={returnFocus}
      style={{ width }}
      className="h-full border-e shadow-soft outline-none data-[state=closed]:animate-drawer-out data-[state=open]:animate-drawer-in"
    >
      <Dialog.Title className="sr-only">{text.nav.label}</Dialog.Title>
      <Sidebar onCollapse={onClose} />
    </Dialog.Content>
  );
}
