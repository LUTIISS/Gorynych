import { language } from "@/lib/language";
import { plain } from "@/lib/words";
import type { SettingsSection } from "@/settings/map";
import { allWords } from "@/text/both";
import type { Words } from "@/text/ru";

type Text = Words["text"];

/** One thing that can be found. Without `line` it is the page as a whole. */
export interface Place {
  section: SettingsSection;
  /** Its `data-setting` on that page. */
  line?: string;
  name(text: Text): string;
  /** What it says about itself, and what can be chosen there. */
  says?(text: Text): string;
  /** What people type who look for it. For most of them it stands in `text.setup.find`. */
  find?(text: Text): readonly string[];
  /** Only a window of the app has it, so nobody else is led there. */
  app?: boolean;
}

const both = (...all: string[]) => all.join(" ");
const allOf = (names: Readonly<Record<string, string>>) => Object.values(names).join(" ");

const page = (section: SettingsSection): Place => ({ section, name: ({ setup }) => setup.names[section] });

/** In the order in which they are offered when they fit equally well. */
export const places: readonly Place[] = [
  page("notices"),
  {
    section: "notices",
    line: "kinds",
    name: ({ setup }) => setup.noticesAbout,
    says: ({ setup }) => both(allOf(setup.noticeKinds), allOf(setup.noticeHints)),
  },
  {
    section: "notices",
    line: "sounds",
    name: ({ news }) => news.sounds.title,
    says: ({ news }) => both(allOf(news.sounds.names), allOf(news.sounds.hints)),
  },
  { section: "notices", line: "phone", name: ({ setup }) => setup.lines.phoneNotices, find: ({ news }) => news.find },
  page("look"),
  { section: "look", line: "theme", name: ({ setup }) => setup.theme, says: ({ setup }) => allOf(setup.themes) },
  { section: "look", line: "text", name: ({ setup }) => setup.textSize, says: ({ setup }) => allOf(setup.textSizes) },
  { section: "look", line: "language", name: ({ setup }) => setup.language, says: ({ setup }) => allOf(setup.languages) },
  page("wardrobe"),
  { section: "wardrobe", line: "themes", name: ({ wardrobe }) => wardrobe.themes, says: ({ setup }) => allOf(setup.palettes) },
  { section: "wardrobe", line: "companions", name: ({ wardrobe }) => wardrobe.companions, says: ({ companion }) => both(companion.lead, allOf(companion.names)) },
  {
    section: "wardrobe",
    line: "desktop",
    name: ({ setup }) => setup.lines.onDesktop,
    says: ({ companion }) => both(companion.leadOut, companion.stepsAside, companion.stepsAsideHint),
    app: true,
  },
  { section: "wardrobe", line: "icons", name: ({ wardrobe }) => wardrobe.icons, says: ({ icons }) => Object.values(icons.all).flat().join(" ") },
  page("voice"),
  { section: "voice", line: "microphone", name: ({ setup }) => setup.lines.microphone },
  { section: "voice", line: "language", name: ({ voice }) => voice.settings.language, says: ({ voice }) => allOf(voice.settings.languages) },
  { section: "voice", line: "names", name: ({ voice }) => voice.settings.words, says: ({ voice }) => voice.settings.wordsHint },
  { section: "voice", line: "sends", name: ({ voice }) => voice.settings.sends, says: ({ voice }) => voice.settings.sendsHint },
  { ...page("keys"), says: ({ keys }) => allOf(keys.names) },
  { ...page("chronicle"), says: ({ chronicle }) => chronicle.hint },
  page("chats"),
  { section: "chats", line: "mind", name: ({ mind }) => mind.title, says: ({ mind }) => mind.usually },
  { section: "chats", line: "mode", name: ({ setup }) => setup.mode, says: ({ setup }) => setup.modeText },
  { section: "chats", line: "enter", name: ({ setup }) => setup.lines.enter, says: ({ setup }) => both(setup.keysLine, setup.keysNow) },
  { section: "chats", line: "together", name: ({ setup }) => setup.lines.together },
  { section: "chats", line: "goes-on", name: ({ setup }) => setup.goesOn, says: ({ setup }) => setup.goesOnHint },
  {
    section: "chats",
    line: "files",
    name: ({ before }) => before.settings.keep,
    says: ({ before }) => both(before.settings.title, before.settings.keepHint),
  },
  page("bounds"),
  { section: "bounds", line: "net", name: ({ net }) => net.title, says: ({ net }) => both(net.question, ...Object.values(net.stops).map(([name]) => name)), find: ({ net }) => net.find },
  { section: "bounds", line: "pause", name: ({ net }) => net.pauseTitle, says: ({ net }) => net.pauseHint, find: ({ net }) => net.find },
  { section: "bounds", line: "allowed", name: ({ setup }) => setup.allowed, says: ({ setup }) => setup.allowedText },
  { section: "bounds", line: "starts", name: ({ trust }) => trust.title, says: ({ trust }) => both(trust.hint, trust.find) },
  page("roles"),
  page("replies"),
  { section: "replies", line: "suggest", name: ({ bubbles }) => bubbles.suggest, says: ({ bubbles }) => bubbles.suggestHint },
  page("clock"),
  { section: "clock", line: "apart", name: ({ clock }) => clock.apart, says: ({ clock }) => clock.apartHint },
  page("projects"),
  page("context"),
  page("skills"),
  page("overview"),
  { section: "overview", line: "writer", name: ({ setup }) => setup.lines.writer },
  { section: "overview", line: "lines", name: ({ setup }) => setup.lines.linesOfChats },
  page("tasks"),
  { section: "tasks", line: "board", name: ({ setup }) => setup.lines.tasksOnBoard },
  { section: "tasks", line: "whose", name: ({ tasks }) => tasks.whose },
  { section: "tasks", line: "copies", name: ({ trees }) => trees.always, says: ({ setup }) => setup.copiesHint },
  { section: "tasks", line: "moves", name: ({ setup }) => setup.lines.movesCards },
  page("accounts"),
  page("devices"),
  { section: "devices", line: "link", name: ({ devices }) => devices.add },
  { section: "devices", line: "outside", name: ({ outside }) => outside.title, says: ({ outside }) => outside.offer },
  { section: "devices", line: "near", name: ({ near }) => near.title, says: ({ near }) => near.offer },
  { section: "devices", line: "password", name: ({ entrance }) => entrance.title, says: ({ entrance }) => entrance.lead, find: ({ entrance }) => entrance.find },
  { section: "devices", line: "awake", name: ({ outside }) => outside.awake, says: ({ outside }) => outside.awakeHint },
  { section: "devices", line: "macs", name: ({ macs }) => macs.title, says: ({ macs }) => macs.lead, find: ({ macs }) => macs.find },
  page("terminal"),
  { section: "terminal", line: "new-ones", name: ({ bringing }) => bringing.byThemselves, says: ({ bringing }) => bringing.byThemselvesText },
  page("copies"),
  { section: "copies", line: "files", name: ({ copies }) => copies.asFiles, says: ({ copies }) => copies.asFilesText },
  { ...page("state"), find: ({ health }) => health.find },
  { section: "state", line: "programs", name: ({ health }) => health.programs, find: ({ health }) => health.findPrograms },
  { section: "state", line: "disk", name: ({ health }) => health.disk, find: ({ health }) => health.findDisk },
  { section: "state", line: "failures", name: ({ health }) => health.troubles, find: ({ health }) => health.findTroubles },
  { section: "state", line: "report", name: ({ health }) => health.copy, says: ({ health }) => health.copyText },
  { ...page("fresh"), find: ({ fresh }) => fresh.find },
  page("app"),
  { section: "app", line: "login", name: ({ setup }) => setup.atLogin },
  { section: "app", line: "update", name: ({ setup }) => setup.lines.update },
  { section: "app", line: "looks", name: ({ update }) => update.looks, says: ({ update }) => update.comes, app: true },
  // It takes along what others set, so it has their words as well, and they are meant first.
  { ...page("profile"), says: ({ profile }) => profile.lead, find: ({ profile }) => profile.find },
  { section: "profile", line: "github", name: () => "GitHub", says: ({ profile }) => profile.github.hint, find: ({ profile }) => profile.github.find },
];

export const idOf = ({ section, line }: Place) => (line ? `${section}/${line}` : section);
/** As this page calls it. */
export const nameOf = (place: Place) => place.name(allWords[language].text);

/** They say nothing about what is looked for: "how do I", "does not work", and everything here is a setting. */
const IDLE = new Set(
  "а в во для до его и из или к как какая какие какой где ли на не нет ни но о об от по под при про с со то у чтобы что я мне мой моя мои это слишком очень опять когда почему зачем можно нельзя могу надо нужно хочу работает работают включить выключить поменять изменить сделать настройка настройки настройку настроек mac мак маке the a an and at do does for how i in is isn't it its my no not of off on or that this to too turn very when want where why with work working change can can't cannot doesn't don't enable disable setting settings".split(
    " ",
  ),
);

/** What a word may end with, the long ones first: "ролей" is found by "роли", and "засыпает" by "засыпать". */
const ENDINGS =
  "ться ами ями ого его ому ему ыми ими ает яет ают яют ать ять ить еть ing ей ов ев ам ям ах ях ом ем ой ый ий ая яя ое ее ые ие ую юю ию ия ии ит ет ят ут ют ал ил ла ли es ed а я о е ы и у ю ь й s".split(
    " ",
  );

function stemOf(word: string): string {
  const end = ENDINGS.find((end) => word.endsWith(end) && word.length - end.length >= 3);
  return end ? word.slice(0, -end.length) : word;
}

const literally = (word: string) => word.replaceAll(/[\\^$.*+?()[\]{}|/]/g, "\\$&");

/** Whether it is there as a word of its own, or as the beginning of a longer one or with another end. Never inside of one: "порт" is no "экспорт". */
type Look = (where: string) => "whole" | "part" | undefined;

function lookFor(word: string): Look {
  const whole = new RegExp(`(?<![\\p{L}\\p{N}])${literally(word)}(?![\\p{L}\\p{N}])`, "u");
  const part = new RegExp(`(?<![\\p{L}\\p{N}])(?:${literally(word)}|${literally(stemOf(word))}\\p{L}{0,3}(?!\\p{L}))`, "u");
  return (where) => (whole.test(where) ? "whole" : part.test(where) ? "part" : undefined);
}

/** How well a word fits: into the name itself, into other words for it, into what it says, and only into the name of its page. */
const POINTS = {
  name: { whole: 8, part: 6 },
  others: { whole: 7, part: 5 },
  says: { whole: 4, part: 3 },
  page: { whole: 1, part: 1 },
};
type Where = keyof typeof POINTS;
const WHERE = Object.keys(POINTS) as Where[];

const known: readonly { place: Place; texts: Record<Where, string> }[] = places.map((place) => {
  const texts = Object.values(allWords).map(({ text }) => text);
  const of = (read: (text: Text) => string | undefined) => plain(texts.map((text) => read(text) ?? "").join(" "));
  return {
    place,
    texts: {
      name: of(place.name),
      others: of((text) => both(text.setup.find[idOf(place)] ?? "", ...(place.find?.(text) ?? []))),
      says: of((text) => place.says?.(text)),
      page: of((text) => text.setup.names[place.section]),
    },
  };
});

function fit(texts: Record<Where, string>, look: Look): number {
  return Math.max(
    ...WHERE.map((where) => {
      const how = look(texts[where]);
      return how ? POINTS[where][how] : 0;
    }),
  );
}

interface Wish {
  /** A phone has no keys. */
  isThere?(place: Place): boolean;
  /** Nothing but a setting can be meant, so the nearest ones are better than none when one of the words is nowhere. */
  nearly?: boolean;
}

/** What is meant by these words, in whichever of the two languages, the best first. */
export function findSettings(words: string, { isThere = () => true, nearly = false }: Wish = {}): Place[] {
  const typed = plain(words)
    .replaceAll("’", "'")
    .split(/[^\p{L}\p{N}'-]+/u)
    .filter((word) => /[\p{L}\p{N}]/u.test(word));
  const telling = typed.filter((word) => !IDLE.has(word));
  const wanted = (telling.length > 0 ? telling : typed).map(lookFor);
  if (wanted.length === 0) return [];
  // They decide between two that fit equally well: "новый mac" is no new chat.
  const idle = typed.filter((word) => IDLE.has(word)).map(lookFor);
  const found = known
    .filter(({ place }) => isThere(place))
    .map(({ place, texts }) => {
      const fits = wanted.map((look) => fit(texts, look));
      const more = idle.filter((look) => look(texts.others) === "whole").length;
      return { place, best: Math.max(...fits), missed: fits.filter((points) => points === 0).length, sum: fits.reduce((a, b) => a + b, 0) + more / 10 };
    })
    // The name of the page alone would bring everything that stands on it.
    .filter(({ best }) => best > POINTS.page.whole);
  const exact = found.filter(({ missed }) => missed === 0);
  const near = nearly && exact.length === 0 ? found.filter(({ best }) => best >= POINTS.others.part) : exact;
  return near.toSorted((a, b) => a.missed - b.missed || b.sum - a.sum).map(({ place }) => place);
}
