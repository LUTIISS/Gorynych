import { Plus } from "lucide-react";
import { Link } from "wouter";
import { Message, SkeletonRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { useNow } from "@/lib/hooks";
import { ChatList } from "@/shell/chat-list";
import { Screen } from "@/shell/screen";
import { useData } from "@/state/data";
import { text } from "@/text";

/** The home of the phone. On a wide screen the same list stands in the sidebar. */
export function ChatsScreen() {
  const ready = useData((data) => data.ready);
  const empty = useData((data) => data.chats.length === 0);
  const now = useNow();
  return (
    <Screen title={text.chats.title}>
      {!ready ? (
        <SkeletonRows count={7} />
      ) : empty ? (
        <Message
          title={text.chats.empty}
          action={
            <Button asChild variant="primary">
              <Link href="/new">
                <Plus />
                {text.nav.newChat}
              </Link>
            </Button>
          }
        >
          {text.chats.emptyText}
        </Message>
      ) : (
        <nav aria-label={text.chats.title} className="-mx-2.5">
          <ChatList now={now} />
        </nav>
      )}
    </Screen>
  );
}
