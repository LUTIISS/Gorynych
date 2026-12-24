import { useEffect } from "react";
import { Redirect, Route, Switch, useLocation } from "wouter";
import { Broken } from "@/components/broken";
import { Message } from "@/components/states";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Overlays } from "@/dialogs/overlays";
import { ROOMY, useMedia } from "@/lib/hooks";
import { AccountsScreen } from "@/screens/accounts";
import { ChatScreen } from "@/screens/chat";
import { ChatsScreen } from "@/screens/chats";
import { ConnectScreen } from "@/screens/connect";
import { DevicesScreen } from "@/screens/devices";
import { NewChatScreen } from "@/screens/new-chat";
import { ProjectsScreen } from "@/screens/projects";
import { SettingsScreen } from "@/screens/settings";
import { StrangerScreen } from "@/screens/stranger";
import { Notices } from "@/shell/notices";
import { Screen } from "@/shell/screen";
import { Shell } from "@/shell/shell";
import { useData } from "@/state/data";
import { connectSession, tryNow, useSession } from "@/state/session";
import { text } from "@/text";

export function App() {
  const [path] = useLocation();
  // Apart from the rest: this page does its work before there is any connection.
  return path === "/connect" ? <ConnectScreen /> : <Connected path={path} />;
}

function Connected({ path }: { path: string }) {
  const phase = useSession((session) => session.phase);
  const unreachable = useSession((session) => session.lost);
  const ready = useData((data) => data.ready);
  useEffect(connectSession, []);

  if (phase === "stranger") return <StrangerScreen />;
  return (
    <TooltipProvider>
      <Shell>
        <Broken key={path}>{unreachable && !ready ? <Unreachable /> : <Pages />}</Broken>
      </Shell>
      <Overlays />
      <Notices />
    </TooltipProvider>
  );
}

function Pages() {
  return (
    <Switch>
      <Route path="/" component={Home} />
      <Route path="/new">
        <NewChatScreen />
      </Route>
      <Route path="/chat/:id">{({ id }) => <ChatScreen id={id} />}</Route>
      <Route path="/w/:id">{({ id }) => <ChatScreen id={id} alone />}</Route>
      <Route path="/chats" component={ChatsScreen} />
      <Route path="/accounts" component={AccountsScreen} />
      <Route path="/projects" component={ProjectsScreen} />
      <Route path="/devices" component={DevicesScreen} />
      <Route path="/settings" component={SettingsScreen} />
      {/* The settings have taken its place on the phone */}
      <Route path="/more">
        <Redirect to="/settings" replace />
      </Route>
      <Route>
        <Screen title={text.page.missing} back="/">
          <Message title={text.page.missing} />
        </Screen>
      </Route>
    </Switch>
  );
}

/** With the list of chats always at hand in the sidebar, the first page is the place to begin a new one. */
function Home() {
  const roomy = useMedia(ROOMY);
  return roomy ? <NewChatScreen home /> : <ChatsScreen />;
}

/** There was no answer from the very beginning, so there is nothing to keep on the screen. */
function Unreachable() {
  return (
    <Screen title={text.app.name}>
      <Message title={text.connection.neverTitle} action={<Button onClick={tryNow}>{text.connection.tryNow}</Button>}>
        {text.connection.neverText}
      </Message>
    </Screen>
  );
}
