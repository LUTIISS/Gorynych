import { CircleDot, ClipboardCopy, ExternalLink, GitPullRequest, Laptop, type LucideIcon, MessageSquare } from "lucide-react";
import { useMemo } from "react";
import { useLocation } from "wouter";
import { addMac } from "@/api/calls";
import { problemText } from "@/api/request";
import { copyText } from "@/lib/clipboard";
import { type OverlayName, useOverlay } from "@/lib/overlay";
import { titleOf } from "@/state/chat-actions";
import { data } from "@/state/data";
import { showNotice } from "@/state/notice";
import { subjectOf } from "@/task/place";
import { text } from "@/text";
import { type Pasted, readPasted } from "./read";

const words = text.pasted;

/** What can be done with it, in the words of the person. */
export interface Offer {
  kind: Pasted["kind"];
  icon: LucideIcon;
  title: string;
  about?: string;
  /** Only a press may write to the clipboard or open a page, so nothing else can be done first. */
  atOnce?: true;
  run(): void;
}

/** The service goes there and gets acquainted. The page never opens such a link itself. */
export async function connectMac(link: string) {
  showNotice(text.macs.adding);
  try {
    showNotice(text.macs.added((await addMac(link)).name));
  } catch (error) {
    showNotice(problemText(error));
  }
}

/** The chat that this address means, here or on a Mac that is connected. */
function chatAt({ host, id }: Extract<Pasted, { kind: "chat" }>) {
  const { chats, macs } = data.get();
  const mac = macs.find(({ address }) => address === host);
  return chats.find((chat) => chat.id === (mac ? `~${mac.id}~${id}` : id));
}

interface Ways {
  navigate(path: string): void;
  open(name: OverlayName, subject: string): void;
}

function offerFor(pasted: Pasted, { navigate, open }: Ways): Offer {
  const { kind } = pasted;
  switch (pasted.kind) {
    case "mac":
      return { kind, icon: Laptop, ...words.mac, run: () => void connectMac(pasted.link) };
    case "chat": {
      const chat = chatAt(pasted);
      if (chat) return { kind, icon: MessageSquare, title: words.chat(titleOf(chat)), run: () => navigate(`/chat/${encodeURIComponent(chat.id)}`) };
      return { kind, icon: Laptop, ...words.noChat, run: () => navigate("/settings/devices#macs") };
    }
    case "claude":
      return {
        kind,
        icon: ClipboardCopy,
        ...words.claude,
        atOnce: true,
        run: () => void copyText(`claude --teleport ${pasted.id}`).then((isCopied) => showNotice(isCopied ? words.teleportCopied : text.common.copyFailed)),
      };
    case "codex":
      return { kind, icon: ExternalLink, ...words.codex, atOnce: true, run: () => void window.open(pasted.link, "_blank", "noopener") };
    case "github": {
      const isPull = pasted.what === "pull";
      return {
        kind,
        icon: isPull ? GitPullRequest : CircleDot,
        title: words.github(pasted.repo, pasted.number, isPull),
        about: words.githubText,
        run: () => open("task", subjectOf(pasted.link)),
      };
    }
  }
}

/** Undefined while the words are only words. */
export function useOffer(said: string): Offer | undefined {
  const [, navigate] = useLocation();
  const { open } = useOverlay();
  return useMemo(() => {
    const pasted = readPasted(said);
    return pasted && offerFor(pasted, { navigate, open });
  }, [said, navigate, open]);
}
