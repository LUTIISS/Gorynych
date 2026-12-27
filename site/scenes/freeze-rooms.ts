import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type Browser, chromium, type Page } from "@playwright/test";
import type { MockCore } from "../../web/tests/mock/core.ts";
import { type Language, speak, word } from "../../web/tests/mock/language.ts";
import { heroes, signs } from "../src/looks.ts";
import { both, drawAgain, faces, nameIn, openApp, type View } from "./camera.ts";
import { cut, type Part } from "../build/html.ts";
import { branchesOf, figuresOf, signsOf, stylesOfFigures } from "./figures.ts";
import { installFreezer, type Kept, type Wish } from "./in-page.ts";
import { loseTheVpn, onlyOnFridays, onTheBoard, pastOfTheShop, runOut, work, writeLetters } from "./later.ts";
import { keepDrawings, palettes, stylesOfPalettes } from "./palettes.ts";
import { compared } from "./pictures.ts";
import { type Moment, tell } from "./world.ts";
import { markAsTaken } from "../../scripts/seen.ts";

/**
 * Takes down what the page shows after the film: one chat in every mood, which can wear every theme, and what is new in the app. It
 * works like freeze.ts, and what comes out lies in scenes/frozen/rooms. Names after the command take only those scenes.
 *
 * Needs the built page: `pnpm build` in web/.
 */

const OUT = join(import.meta.dirname, "frozen/rooms");
const SHOTS = join(import.meta.dirname, "../shots");
/** Which rules each scene needs, for a run that takes only some of them. Of the build of the app, so it is not kept with the sources. */
const MEMORY = join(import.meta.dirname, "../node_modules/.rooms");
const only = process.argv.slice(2);
const LATIN = await nameIn("en");

/** The third one is the window of a single chat on the Mac, as narrow as the app lets it be. The page shows it where it is on a phone itself. */
const sizes = ["wide", "phone", "window"] as const;
type Size = (typeof sizes)[number];

interface Scene {
  name: string;
  size: Size;
  moment: Moment;
  view: View;
  /** The places in it that the page has to find again. */
  parts: Record<string, string>;
  /** What to take. An open menu lies outside of the page, and of the slate only the card is wanted. */
  root?: "body" | "main";
  /** Only the last message of a long conversation with its answer, read from the beginning. */
  isLast?: boolean;
  /** The page draws it as wide as its frame is, and somebody stands on the field: one can choose who. All others keep their width. */
  hasCompanion?: boolean;
  before?(core: MockCore): void;
  act?: Act;
  /** What a press on the page can make of it. Every step goes on from the one before, and only these parts of what the app shows then are kept. */
  steps?: { parts?: Record<string, string>; keep: string[]; all(core: MockCore): [name: string, act: Act][] };
}

type Act = (page: Page, core: MockCore) => Promise<void>;

const chat = "/chat/cart";
const wide = { width: 1240, height: 600, light: true };
const phone = { width: 390, height: 720, light: true, phone: true };
/** As large as the window on the desktop of the page is, where that is 1440 wide. */
const desktop = { width: 1040, height: 698 };
/** High enough for all three answers, one under another. */
const narrow = { path: "/w/cart", width: 380, height: 1500, light: true };
/** A conversation is read at its end, however high the window is (rooms.ts). */
const talk = { talk: ".scroller.unanchored" };
const parts = { ...talk, dock: "main > div > div:last-child", companion: "[data-companion]" };

/** Which model answers and how hard it thinks: the button beside the field, and the panel over it. */
const mind = () => word("Модель и сколько думать", "Model and effort");

async function openMind(page: Page) {
  await page.getByRole("button", { name: mind() }).click();
  await page.getByRole("radio", { name: "Max", exact: true }).waitFor();
}

/** One of the steps, by the name that the program gives it. */
const think = (name: string): Act => (page) => page.getByRole("radio", { name, exact: true }).check();

/** The commits, and not the files in one that is open. */
const commit = "[data-step] button[aria-expanded]:not([data-step] section *)";
/** One of them, from the newest on. The one that was open closes by itself. */
const openCommit = (place: number): Act => async (page) => {
  // At its first word: the way to the chat has a place of its own, and on a phone that lies in the middle.
  await page.locator(commit).nth(place).click({ position: { x: 10, y: 10 } });
  await page.getByRole("region", { name: word("Что изменилось", "What has changed") }).getByRole("list").waitFor();
};

/** The one that is chosen when the form is taken down. On the page it can be any of them, so its words give way to marks. */
const CHOSEN = 0;
const tasksOf = (core: MockCore) => core.above.tasks.shop!.tasks;

/** The first field of a new chat with its list open. */
async function openTasks(page: Page) {
  await page.getByRole("combobox", { name: word("Задача", "Task"), exact: true }).click();
  await page.getByRole("listbox", { name: word("Выбрать из GitHub", "Choose one from GitHub") }).getByRole("option").first().waitFor();
}

/** The task has brought its project, a copy with a branch and the first words along. */
async function takeTask(page: Page, core: MockCore) {
  await openTasks(page);
  await page.getByRole("option", { name: tasksOf(core)[CHOSEN]!.title }).click();
  await page.getByRole("textbox", { name: word("Название ветки", "Branch name") }).waitFor();
}

async function beginWithTask(page: Page, core: MockCore) {
  await takeTask(page, core);
  await page.getByRole("button", { name: word("Начать чат", "Start"), exact: true }).click();
  await page.waitForURL(/\/chat\//);
  await page.getByText(word("Думает", "Thinking")).first().waitFor();
}

/** A task on the slate that the companion on the desktop holds out. */
const writeTask = (page: Page) =>
  page.getByRole("textbox", { name: word("Что сделать?", "What should be done?") }).fill(word("Собери страницу доставки: сроки, цены, карта", "Build the page about delivery: times, prices, a map"));

const scenes = (): Scene[] => [
  { name: "chat", size: "wide", moment: "allowed", view: { path: chat, ...wide }, parts, hasCompanion: true },
  { name: "works", size: "wide", moment: "allowed", view: { path: chat, ...wide }, parts, hasCompanion: true, act: async (_, core) => work(core) },
  { name: "needed", size: "wide", moment: "waits", view: { path: chat, ...wide }, parts: { ...parts, allow: "[data-open-ask] button.bg-primary" }, hasCompanion: true },
  { name: "spent", size: "wide", moment: "allowed", view: { path: chat, ...wide }, parts, hasCompanion: true, act: async (_, core) => runOut(core) },
  // Its window is as large as the app opens it on the desktop.
  { name: "slate", size: "wide", moment: "waits", view: { path: "/slate", width: 440, height: 560, light: true }, parts: {}, root: "main", act: writeTask },
  ...(["wide", "window"] as const).flatMap((size): Scene[] => {
    const now = ".lanes article > div:last-child > p";
    const usual = { size, moment: "allowed", view: size === "wide" ? { path: chat, ...wide, ...desktop } : narrow, isLast: true } as const;
    return [
      { ...usual, name: "vpn", parts: { page: "main", letter: ".lanes article .prose", now }, act: async (_, core) => writeLetters(core) },
      {
        ...usual,
        name: "vpn-held",
        parts: { now, line: "[data-top-line]", go: "[data-top-line] button" },
        async act(_, core) {
          writeLetters(core);
          loseTheVpn(core);
        },
      },
    ];
  }),
  ...(["wide", "phone"] as const).flatMap((size): Scene[] => {
    const [view, isWide] = [size === "wide" ? wide : phone, size === "wide"];
    const usual = { size, moment: "allowed", view: { path: chat, ...view }, parts: {} } as const;
    const field = `[role=combobox][aria-label="${word("Задача", "Task")}"]`;
    const form: Scene = { ...usual, name: "task", view: { path: "/new?project=shop", ...view, ...(isWide && { width: 1000, height: 671 }) }, root: "body", before: onTheBoard };
    return [
      { ...form, parts: { field, option: "[role=option]" }, act: openTasks },
      { ...form, name: "task-taken", parts: { field, start: "button[type=submit]" }, act: takeTask },
      // The way back: the plus at the side, or the arrow at the top of a phone.
      { ...form, name: "task-begun", parts: { again: isWide ? 'a[href="/new"]' : `[data-head] a[aria-label="${word("Назад", "Back")}"]` }, act: beginWithTask },
      {
        ...usual,
        name: "mind",
        view: { path: "/chat/fridays", ...view, ...(isWide && desktop) },
        root: "body",
        parts: {
          panel: "[role=dialog]",
          scale: "[data-scale]",
          means: "[role=dialog] p[aria-live]",
          foot: "[role=dialog] div:has(> [role=status])",
          button: `button[aria-label^="${mind()}"]`,
        },
        before: onlyOnFridays,
        act: openMind,
        steps: {
          keep: ["panel", "button"],
          // Medium is what the program does by itself, and here somebody has chosen it. At the end one of them becomes usual.
          all: () => [
            ["low", think("Low")],
            ["high", think("High")],
            ["xhigh", think("Extra high")],
            ["max", think("Max")],
            ["medium", think("Medium")],
            [
              "usual",
              async (page, core) => {
                await think("Max")(page, core);
                await page.getByRole("button", { name: word("Так во всех новых чатах", "Use in all new chats") }).click();
                await page.getByText(word("Теперь так обычно", "This is your usual now")).waitFor();
              },
            ],
          ],
        },
      },
      {
        ...usual,
        name: "history",
        view: { path: "/project/shop/history", ...view, ...(isWide && desktop) },
        parts: { list: "main .scroller", commit, subject: `${commit} + span > span:first-child` },
        before: pastOfTheShop,
        steps: {
          parts: { details: "[data-step] section" },
          keep: ["details"],
          all: ({ above }) => above.pasts.shop!.steps.map((_, place) => [String(place), openCommit(place)]),
        },
      },
    ];
  }),
];

async function open(browser: Browser, scene: Scene) {
  const opened = await openApp(browser, scene.view, (core) => {
    tell(core, scene.moment);
    const companion = scene.hasCompanion ? "maiden" : null;
    core.state.settings = { ...core.state.settings, theme: "light", palette: "newyear", companion, bubbles: [] };
    if (scene.size !== "phone") core.app = { atLogin: false };
    scene.before?.(core);
  });
  const { page, core } = opened;
  page.setDefaultTimeout(8000);
  try {
    const fold = page.getByRole("button", { name: word("Свернуть панель", "Collapse the sidebar") });
    if (scene.size === "wide" && (await fold.isVisible())) await fold.click();
    await scene.act?.(page, core);
  } catch (error) {
    await page.screenshot({ path: join(SHOTS, `broken-${scene.size}-${scene.name}.png`) });
    await page.context().close();
    await core.stop();
    throw error;
  }
  await page.mouse.move(0, 0);
  await page.waitForTimeout(500);
  return opened;
}

/** Only what can be seen of a long conversation, and a little more. */
const shorten = (page: Page, isLast = false) =>
  page.evaluate((isLast) => {
    const talk = document.querySelector<HTMLElement>(".scroller.unanchored");
    const rounds = talk?.querySelectorAll(":scope > div:nth-child(2) > *");
    if (!talk || !rounds) return;
    [...rounds].slice(0, isLast ? -1 : -2).forEach((one) => one.remove());
    talk.scrollTop = isLast ? 0 : talk.scrollHeight;
  }, isLast);

/** A task as the page needs it, to put it where the chosen one stood. */
interface Taken {
  number: number;
  title: string;
  branch: string;
  url: string;
}
const marks = ({ number, title, branch, url }: Taken) => [[url, "%url%"], [branch, "%branch%"], [title, "%title%"], [`#${number}`, "#%number%"]] as const;

/** The app itself has to show each of these words. Otherwise the marks would stand for something that is not there. */
function mark(html: string, name: string, task: Taken): string {
  return marks(task).reduce((all, [words, mark]) => {
    if (name === "task-taken" && !all.includes(words)) throw new Error(`${name} does not say ${words}`);
    return all.replaceAll(words, mark);
  }, html);
}
const unmark = (html: string, task: Taken) => marks(task).reduce((all, [words, mark]) => all.replaceAll(mark, words), html);

const file = (size: Size, name: string) => `${size}-${name}.html`;
const type = await faces();
const browser = await chromium.launch({ channel: "chrome" });
const broken: string[] = [];
await mkdir(OUT, { recursive: true });
await mkdir(MEMORY, { recursive: true });
await mkdir(SHOTS, { recursive: true });
if (only.length === 0) await rm(MEMORY, { recursive: true }).then(() => mkdir(MEMORY));

// What does not depend on a language.
const figures = await figuresOf(heroes);
await writeFile(join(OUT, "figures.json"), JSON.stringify(figures));
await writeFile(join(OUT, "figures.css"), await stylesOfFigures(figures));
await writeFile(join(OUT, "signs.json"), JSON.stringify(await signsOf(signs)));
const colours = await stylesOfPalettes();
await writeFile(join(OUT, "palettes.css"), colours);
await rm(join(OUT, "drawings"), { recursive: true, force: true });
await keepDrawings(join(OUT, "drawings"));

/** The colours with their drawings in them, for a page that lies nowhere. */
async function whole(): Promise<string> {
  let css = colours;
  for (const [, name] of colours.matchAll(/url\("(drawings\/[^"]+)"\)/g)) {
    const data = (await readFile(join(OUT, name!))).toString("base64");
    css = css.replaceAll(`url("${name}")`, `url("data:image/svg+xml;base64,${data}")`);
  }
  return css;
}

for (const language of ["ru", "en"] as Language[]) {
  speak(language);
  const appName = await nameIn(language);
  const out = join(OUT, language);
  await mkdir(out, { recursive: true });
  for (const size of sizes) {
    let styles = "";
    let chosen: Taken | undefined;
    const taken: { scene: Scene; html: string; real: Buffer }[] = [];
    const known: Record<string, Kept> = JSON.parse(await readFile(join(MEMORY, `${language}-${size}.json`), "utf8").catch(() => "{}"));
    for (const scene of scenes().filter((one) => one.size === size && (only.length === 0 || only.includes(one.name)))) {
      const opened = await open(browser, scene).catch((error: Error) => {
        broken.push(`${language} ${size} ${scene.name}: ${error.message.split("\n").slice(0, 3).join(" ")}`);
      });
      if (!opened) continue;
      const { page, core } = opened;
      await page.evaluate(`(${installFreezer.toString()})()`);
      await shorten(page, scene.isLast);
      await page.waitForTimeout(200);
      // The app goes along to the end of what is being written. Here it is read from its beginning.
      if (scene.isLast) await page.evaluate(() => (document.querySelector(".scroller.unanchored")!.scrollTop = 0));
      const wish = { root: scene.root ?? "#root", parts: scene.parts, name: appName, isFixed: !scene.hasCompanion };
      const take = async (wish: Wish) => {
        const real = await page.screenshot({ animations: "disabled" });
        const { html, kept } = await page.evaluate((wish) => window.freezer.take(wish), wish);
        // Folders have the name of the app in Latin letters, in every language.
        return { html: html.replaceAll(LATIN, "%latin%"), kept, real };
      };
      const { kept, real, ...first } = await take(wish);
      let { html } = first;
      if (scene.name.startsWith("task")) {
        const tasks = tasksOf(core);
        const branches = await branchesOf(tasks);
        const all = tasks.map(({ number, title, url }, place): Taken => ({ number, title, url, branch: branches[place]! }));
        await writeFile(join(out, "tasks.json"), JSON.stringify(all));
        chosen = all[CHOSEN]!;
        if (scene.name !== "task") html = mark(html, scene.name, chosen);
      }
      known[scene.name] = kept;
      taken.push({ scene, html, real });
      const pieces: Record<string, Record<string, string>> = {};
      for (const [step, act] of scene.steps?.all(core) ?? []) {
        const name = `${scene.name}-${step}`;
        await act(page, core);
        await page.mouse.move(0, 0);
        await page.waitForTimeout(400);
        const next = await take({ ...wish, parts: { ...scene.parts, ...scene.steps!.parts } });
        known[name] = next.kept;
        taken.push({ scene: { ...scene, name }, html: next.html, real: next.real });
        pieces[step] = Object.fromEntries(
          scene.steps!.keep.map((part) => {
            const [{ from, end }] = cut(next.html, part) as [Part];
            return [part, next.html.slice(from, end)];
          }),
        );
      }
      if (scene.steps) await writeFile(join(out, `${size}-${scene.name}.json`), JSON.stringify(pieces));
      const all = Object.values(known).reduce(both);
      // Colours and drawings of the themes come from palettes.ts. In the settings the app has all of them on one page.
      styles = (await page.evaluate((kept) => window.freezer.styles(kept), all))
        .replace(/(?:\[data-palette="[^"]+"\],?)+\{[^}]*\}/g, "")
        .replace(/url\("?\/assets\/[^)]+\)/g, "none");
      await writeFile(join(out, file(size, scene.name)), html);
      console.log(`${language} ${size} ${scene.name} ${Math.round(html.length / 1024)} kB`);

      // Every theme by day and by night, as the app itself wears it.
      if (scene.name === "chat" && language === "ru") {
        for (const palette of ["graphite", ...palettes]) {
          for (const theme of ["dark", "light"]) {
            core.state.settings = { ...core.state.settings, theme, palette };
            core.push({ type: "settings", settings: core.state.settings, language });
            await page.waitForTimeout(350);
            await page.screenshot({ path: join(SHOTS, `wears-${palette}-${theme}-real.png`), animations: "disabled" });
          }
        }
      }
      await page.context().close();
      await core.stop();
    }
    await writeFile(join(MEMORY, `${language}-${size}.json`), JSON.stringify(known));
    if (!styles) continue;
    await writeFile(join(out, `${size}.css`), styles);
    console.log(`${language} ${size} styles ${Math.round(styles.length / 1024)} kB`);

    // Drawn again without the app around it, it has to look the same.
    const around = await whole();
    for (const { scene, html, real } of taken) {
      const { width, height } = scene.view;
      const attributes = 'class="room" data-wears="newyear" data-time="day"';
      const drawn = (chosen ? unmark(html, chosen) : html).replaceAll("%name%", appName).replaceAll("%latin%", LATIN);
      const page = await drawAgain(browser, { width, height, html: drawn, styles, type, around, attributes });
      const { again, share } = await compared(page, real);
      // The slate stands at the lower edge of its window, and alone at the upper one. There an eye has to compare the two.
      if (scene.root !== "main" && share > 0.02) broken.push(`${language} ${size} ${scene.name} differs by ${(share * 100).toFixed(1)} %`);
      await writeFile(join(SHOTS, `room-${language}-${size}-${scene.name}-real.png`), real);
      await writeFile(join(SHOTS, `room-${language}-${size}-${scene.name}-frozen.png`), again);
      console.log(`${language} ${size} ${scene.name}, ${(share * 100).toFixed(2)} % differs`);
      if (scene.name === "chat" && language === "ru") {
        for (const palette of ["graphite", ...palettes]) {
          for (const [theme, time] of [["dark", "night"], ["light", "day"]] as const) {
            await page.evaluate(
              ([palette, time]) => {
                const host = document.getElementById("host")!;
                host.dataset.wears = palette;
                if (time === "day") host.dataset.time = time;
                else delete host.dataset.time;
              },
              [palette, time] as const,
            );
            await page.waitForTimeout(150);
            const app = await readFile(join(SHOTS, `wears-${palette}-${theme}-real.png`));
            const { again: worn, share } = await compared(page, app);
            await writeFile(join(SHOTS, `wears-${palette}-${theme}-frozen.png`), worn);
            if (share > 0.02) broken.push(`${palette} ${theme} differs by ${(share * 100).toFixed(1)} %`);
            console.log(`${palette} ${theme}, ${(share * 100).toFixed(2)} % differs`);
          }
        }
      }
      await page.close();
    }
  }
}
await browser.close();
if (broken.length > 0) {
  console.error(`Not as in the app, the pictures are in shots/:\n${broken.join("\n")}`);
  process.exit(1);
}
if (only.length === 0) markAsTaken("rooms");
