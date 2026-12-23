import { Dialog } from "radix-ui";
import { type ReactNode, useEffect, useState } from "react";
import { useLocation } from "wouter";
import { ROOMY, useMedia, WIDE } from "@/lib/hooks";
import { Rail, Sidebar } from "@/shell/sidebar";
import { TabBar } from "@/shell/tab-bar";
import { text } from "@/text";

/** The frame around every page. On a phone a chat takes the whole screen, and the tabs stay with the lists. */
export function Shell({ children }: { children: ReactNode }) {
  const wide = useMedia(WIDE);
  const roomy = useMedia(ROOMY);
  const [path] = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const inside = path.startsWith("/chat/") || path === "/new";

  // The chat alone: no sidebar, no tabs, no way to other places.
  if (path.startsWith("/w/")) {
    return (
      <div className="fixed inset-x-0 top-app-top isolate flex h-app flex-col">
        <main className="flex min-h-0 flex-1 flex-col">{children}</main>
      </div>
    );
  }

  return (
    <div className="fixed inset-x-0 top-app-top isolate flex h-app">
      {wide ? (
        <div className="shrink-0 border-e bg-sidebar ps-safe-left">
          {roomy && !collapsed ? (
            <Sidebar onCollapse={() => setCollapsed(true)} />
          ) : (
            <FoldedSidebar onExpand={roomy ? () => setCollapsed(false) : undefined} />
          )}
        </div>
      ) : null}
      <div className="flex min-w-0 flex-1 flex-col">
        <main className="flex min-h-0 flex-1 flex-col">{children}</main>
        {wide || inside ? null : <TabBar />}
      </div>
    </div>
  );
}

/** Where the whole sidebar would leave too little for the chat, it slides over it for a moment. */
function FoldedSidebar({ onExpand }: { onExpand?: () => void }) {
  const [open, setOpen] = useState(false);
  const [path] = useLocation();
  useEffect(() => setOpen(false), [path]);

  return (
    <>
      <Rail onExpand={onExpand ?? (() => setOpen(true))} />
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-x-0 top-app-top flex h-app bg-veil data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in">
            <Dialog.Content
              aria-describedby={undefined}
              className="h-full border-e shadow-soft outline-none data-[state=closed]:animate-drawer-out data-[state=open]:animate-drawer-in"
            >
              <Dialog.Title className="sr-only">{text.nav.label}</Dialog.Title>
              <Sidebar onCollapse={() => setOpen(false)} />
            </Dialog.Content>
          </Dialog.Overlay>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
