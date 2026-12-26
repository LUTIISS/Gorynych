import { askForSite } from "@/api/calls";
import { problemText } from "@/api/request";
import { guest } from "@/entrance/guest";
import { isInstalled } from "@/lib/device";
import { onThisMac } from "@/lib/link";
import { isElsewhere } from "@/macs/mark";
import { useChatHere } from "@/papers/here";
import { useData } from "@/state/data";
import { showNotice } from "@/state/notice";
import { text } from "@/text";

/** Under these names a server on the Mac is reached there, and nowhere else. */
const THE_MAC = ["localhost", "127.0.0.1", "0.0.0.0", "[::1]"];

/** A server that somebody has started answers only on the Mac it runs on. */
export function isOnTheMac(address: string): boolean {
  if (!/^https?:\/\//i.test(address) || !URL.canParse(address)) return false;
  const { hostname } = new URL(address);
  return THE_MAC.includes(hostname) || hostname.endsWith(".localhost");
}

/** What our page and the Mac need to know of such an address. Nothing for one that the Mac cannot hand over. */
export function siteOf(address: string): { port: number; way: string } | undefined {
  if (!isOnTheMac(address)) return undefined;
  const { protocol, hostname, port, pathname, search, hash } = new URL(address);
  if (protocol !== "http:" || !THE_MAC.includes(hostname)) return undefined;
  return { port: Number(port || 80), way: `${pathname}${search}${hash}` };
}

/** On another device `localhost` is that device. There the Mac hands its sites over, but not to a guest. */
export const showsSites = () => !onThisMac() && !guest.get();

/** The project of the chat that is open, when it lives on this Mac. */
export function useProjectHere(): string | undefined {
  const chatId = useChatHere();
  return useData(({ chats, projects }) => {
    const chat = chats.find(({ id }) => id === chatId);
    return chat && !isElsewhere(chat.id) && projects.some(({ id }) => id === chat.projectId) ? chat.projectId : undefined;
  });
}

/**
 * Shows a site of the Mac on this device. A new tab has to be asked for while the finger is still on the glass, and the Mac needs a moment to open the way. In an
 * app on the Home Screen there are no tabs: what is not its own comes up over it, and goes away again.
 */
export async function openSite(projectId: string, { port, way }: { port: number; way: string }) {
  const tab = isInstalled() ? null : window.open("", "_blank");
  if (tab) {
    // What opens there was written by somebody else, and has nothing to do with this page.
    tab.opener = null;
    tab.document.title = `localhost:${port}`;
    tab.document.body.textContent = text.servers.opening;
  }
  try {
    const { url } = await askForSite(projectId, port, way);
    if (tab) tab.location.replace(url);
    else window.location.assign(url);
  } catch (error) {
    tab?.close();
    showNotice(problemText(error));
  }
}
