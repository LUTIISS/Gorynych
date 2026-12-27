import { useEffect } from "react";
import { Redirect, Route, Switch, useLocation } from "wouter";
import { Broken } from "@/components/broken";
import { Message } from "@/components/states";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Overlays } from "@/dialogs/overlays";
import { Confirming } from "@/face/confirming";
import { Lock, Splash } from "@/face/lock";
import { ROOMY, useMedia } from "@/lib/hooks";
import { fetchAhead, later } from "@/lib/later";
import { onThisMac } from "@/lib/link";
import { ChatsScreen } from "@/screens/chats";
import { type SettingsSection, settingsAddress } from "@/settings/map";
import { Notices } from "@/shell/notices";
import { Screen } from "@/shell/screen";
import { Shell } from "@/shell/shell";
import { useSignsOfThePerson } from "@/state/away";
import { useData } from "@/state/data";
import { beginSession, tryNow, useSession } from "@/state/session";
import { useStore } from "@/state/store";
import { welcome } from "@/state/welcome";
import { text } from "@/text";
import { WayToTheMac } from "@/way/steps";

/** A place that takes longer than the blink of an eye says that it is coming. */
function OnItsWay() {
  return (
    <div role="status" aria-label={text.common.loading} className="animate-fade-late p-5 pt-10 md:p-10">
      <div className="skeleton h-40 rounded-xl" />
    </div>
  );
}

// Whoever is not let in yet begins with one of these.
const ConnectScreen = later(() => import("@/later/door").then((file) => file.ConnectScreen), Splash);
const StrangerScreen = later(() => import("@/later/door").then((file) => file.StrangerScreen), Splash);
const NewKeyScreen = later(() => import("@/later/door").then((file) => file.NewKeyScreen), Splash);
const HomeScreenStep = later(() => import("@/later/door").then((file) => file.HomeScreenStep), Splash);

// The frame and the list of chats come at once: a phone begins with them. These follow, the most wanted first.
const ChatScreen = later(() => import("@/later/chat").then((file) => file.ChatScreen), OnItsWay);
const NewChatScreen = later(() => import("@/later/chat").then((file) => file.NewChatScreen), OnItsWay);
const SettingsScreen = later(() => import("@/later/places").then((file) => file.SettingsScreen), OnItsWay);
const AccountsScreen = later(() => import("@/later/places").then((file) => file.AccountsScreen), OnItsWay);
const ProjectsScreen = later(() => import("@/later/places").then((file) => file.ProjectsScreen), OnItsWay);
const ProjectScreen = later(() => import("@/later/places").then((file) => file.ProjectScreen), OnItsWay);
const FilesScreen = later(() => import("@/later/places").then((file) => file.FilesScreen), OnItsWay);
const HistoryScreen = later(() => import("@/later/places").then((file) => file.HistoryScreen), OnItsWay);
const WorktreesScreen = later(() => import("@/later/places").then((file) => file.WorktreesScreen), OnItsWay);
const SortingScreen = later(() => import("@/later/places").then((file) => file.SortingScreen), OnItsWay);
const BoardScreen = later(() => import("@/later/places").then((file) => file.BoardScreen), OnItsWay);
const LibraryScreen = later(() => import("@/later/places").then((file) => file.LibraryScreen), OnItsWay);
const SessionsScreen = later(() => import("@/later/places").then((file) => file.SessionsScreen), OnItsWay);
const OverviewWindow = later(() => import("@/later/places").then((file) => file.OverviewWindow), OnItsWay);
const PaperWindow = later(() => import("@/later/files").then((file) => file.PaperWindow), OnItsWay);
/** With everything that a gingerbread in the hand is made of, and hardly anybody goes there every day. */
const ChronicleScreen = later(() => import("@/chronicle/chronicle-screen").then((file) => file.ChronicleScreen), OnItsWay, "rare");

export function App() {
  const [path] = useLocation();
  // Apart from the rest: this page does its work before there is any connection.
  return path === "/connect" ? <ConnectScreen /> : <Connected path={path} />;
}

function Connected({ path }: { path: string }) {
  const phase = useSession((session) => session.phase);
  const unreachable = useSession((session) => session.lost);
  const ready = useData((data) => data.ready);
  const isNew = useStore(welcome, (value) => value);
  useEffect(beginSession, []);
  useSignsOfThePerson();
  useEffect(() => {
    if (!ready) return;
    const timer = setTimeout(fetchAhead, 300);
    return () => clearTimeout(timer);
  }, [ready]);

  if (phase === "stranger" || phase === "link_or_face") return <StrangerScreen />;
  if (phase === "make_key") return <NewKeyScreen />;
  if (phase === "unknown" && !unreachable) return <Splash />;
  if (phase === "connected" && isNew) return <HomeScreenStep />;
  return (
    <TooltipProvider>
      <Shell>
        {/* The library stays while one goes from skill to skill, and the list in it as well. So do the settings. */}
        <Broken key={/^\/(skills|settings)(?=\/|$)/.exec(path)?.[0] ?? path} where={path.split("/")[1] || "home"}>
          {unreachable && !ready ? <Unreachable /> : <Pages />}
        </Broken>
      </Shell>
      <Broken where="dialogs" instead={nothing}>
        <Overlays />
      </Broken>
      <Broken where="notices" instead={nothing}>
        <Notices />
      </Broken>
      <Confirming />
      <Lock />
    </TooltipProvider>
  );
}

/** Without it the page is still good. */
const nothing = () => null;

function Pages() {
  return (
    <Switch>
      <Route path="/" component={Home} />
      <Route path="/new">
        <NewChatScreen />
      </Route>
      <Route path="/chat/:id">{({ id }) => <ChatScreen id={id} />}</Route>
      <Route path="/w/:id">{({ id }) => <ChatScreen id={id} alone />}</Route>
      <Route path="/o/:id">{({ id }) => <OverviewWindow id={id} />}</Route>
      <Route path="/f/:id/:file">{({ id, file }) => <PaperWindow chatId={id} file={file} />}</Route>
      <Route path="/chats" component={ChatsScreen} />
      <Route path="/files" component={FilesScreen} />
      <Route path="/sessions" component={SessionsScreen} />
      <Route path="/skills/*?" component={LibraryScreen} />
      <Route path="/board" component={BoardScreen} />
      <Route path="/accounts" component={AccountsScreen} />
      <Route path="/projects" component={ProjectsScreen} />
      <Route path="/project/:id">{({ id }) => <ProjectScreen id={id} />}</Route>
      <Route path="/project/:id/worktrees">{({ id }) => <WorktreesScreen id={id} />}</Route>
      <Route path="/project/:id/history">{({ id }) => <HistoryScreen id={id} />}</Route>
      <Route path="/project/:id/sort">{({ id }) => <SortingScreen key={id} id={id} />}</Route>
      <Route path="/settings/*?" component={SettingsScreen} />
      {/* They had addresses of their own once */}
      <Route path="/devices">
        <ToSettings section="devices" />
      </Route>
      <Route path="/wardrobe">
        <ToSettings section="wardrobe" />
      </Route>
      <Route path="/chronicle" component={ChronicleScreen} />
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

/** With everything behind the question mark: a dialog may be open. */
const ToSettings = ({ section }: { section: SettingsSection }) => <Redirect to={settingsAddress(section) + window.location.search} replace />;

/** With the list of chats always at hand in the sidebar, the first page is the place to begin a new one. */
function Home() {
  const roomy = useMedia(ROOMY);
  return roomy ? <NewChatScreen home /> : <ChatsScreen />;
}

/** There was no answer from the very beginning, so there is nothing to keep on the screen. */
function Unreachable() {
  const words = text.connection;
  if (!onThisMac()) {
    return (
      <Screen title={text.app.name} saysLost>
        <WayToTheMac />
      </Screen>
    );
  }
  return (
    <Screen title={text.app.name}>
      <Message title={words.neverTitle} action={<Button onClick={() => void tryNow()}>{words.tryNow}</Button>}>
        {words.neverText}
      </Message>
    </Screen>
  );
}
