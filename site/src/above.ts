import { dress, find } from "./dress.ts";
import { type Box, faceWidth, type Layout, PHONE_HEIGHT } from "./layout.ts";
import { during, since } from "./moments.ts";
import type { Three } from "./necks.ts";
import { piece, type Screen } from "./screen.ts";
import { clamp, mix } from "./time.ts";

export interface AbovePack {
  overview: string;
  /** The same overview after one more step of the plan. */
  digest: string;
  board: string;
  limits: string;
}

/** A chat leaves the list and becomes a card. */
interface Flight {
  card: HTMLElement;
  /** The way back to its row, in pixels of the app. */
  x: number;
  y: number;
}

/** The project from above and the limits: the overview, the board, the subscriptions. */
export class Above {
  /** Over which places of the window the bars stand while the board is there. */
  columns: Three<number> = [0, 0, 0];
  private readonly overview: Screen;
  /** The board without its cards, and the cards without the board: they fly before the rest is there. */
  private readonly board: Screen;
  private readonly cards: Screen;
  private readonly limits: Screen;
  private readonly digests: [before: HTMLElement, after: HTMLElement];
  private flights: Flight[] = [];
  /** How far the overview and the subscriptions go up, in pixels of the app. */
  private toPlan = 0;
  private toOthers = 0;

  constructor(stage: HTMLElement, base: Screen, pack: AbovePack) {
    this.limits = base.beside(pack.limits);
    this.cards = base.beside(pack.board);
    this.board = base.beside(pack.board);
    this.overview = base.beside(pack.overview);
    this.cards.root.append(find<HTMLTemplateElement>(stage, ".only-cards").content.cloneNode(true));
    this.board.root.append(find<HTMLTemplateElement>(stage, ".no-cards").content.cloneNode(true));
    const before = this.overview.part("digest");
    const after = piece(pack.digest);
    before.after(after);
    this.digests = [before, after];
  }

  /** `height` is that of the window, in pixels of the app. */
  fit(layout: Layout, height: number) {
    const { overview, board, cards, limits, digests } = this;
    const isWide = layout.face === "wide";
    for (const screen of [overview, board, cards, limits]) {
      if (isWide) screen.size(height);
      else screen.size(height, 50, height < PHONE_HEIGHT - 1 ? 0 : 26);
    }

    const base = cards.host.getBoundingClientRect();
    const scale = base.width / faceWidth[layout.face];
    const place = (one: Element) => {
      const { left, top } = one.getBoundingClientRect();
      return { x: (left - base.left) / scale, y: (top - base.top) / scale };
    };

    for (const { card } of this.flights) dress(card, "transform", "");
    this.flights = cards.all<HTMLElement>("li [data-chat]").map((link) => {
      const card = link.closest("li")!;
      if (!isWide) return { card, x: 0, y: 46 };
      const row = place(find(overview.root, `[data-chat="${link.dataset.chat}"]`));
      const to = place(card);
      return { card, x: row.x - to.x - 14, y: row.y - to.y - 8 };
    });

    // On a phone the plan and the other subscriptions are further down.
    const page = overview.part("page");
    dress(page, "transform", "");
    digests[1].classList.remove("gone");
    digests[0].classList.add("gone");
    this.toPlan = isWide ? 0 : place(digests[1].querySelectorAll("section")[1]!).y - place(page).y;
    const list = limits.part("page");
    this.toOthers = Math.min(isWide ? 460 : 560, Math.max(0, list.offsetHeight - list.parentElement!.clientHeight));

    const { window: box, phone } = layout;
    const columns = cards.all("section").map((one) => box.x + (place(one).x + 24) * layout.scale);
    this.columns = isWide
      ? [columns[1]!, columns[2]!, columns[3]!]
      : [phone.x + phone.w * 0.1, phone.x + phone.w * 0.33, phone.x + phone.w * 0.56];
  }

  paint(time: number, layout: Layout, frame: Box) {
    const { overview, board, cards, limits, digests, flights } = this;
    const isWide = layout.face === "wide";
    const scale = isWide ? layout.scale : frame.w / faceWidth.phone;
    // While the window opens again, the page is seen through it and does not grow with it.
    const x = isWide ? (layout.window.w - frame.w) / 2 / scale : 0;
    for (const screen of [overview, board, cards, limits]) screen.place(scale, x);

    // One page goes before the next one comes. Two at a time could not be read, and in between there are the cards.
    overview.show(during(time, isWide ? "overviewComes" : "overviewComesOnPhone") * (1 - during(time, "overviewGoes")));
    dress(overview.part("page"), "transform", `translateY(${(-this.toPlan * during(time, "toThePlan")).toFixed(1)}px)`);
    digests.forEach((one, place) => one.classList.toggle("gone", time > since.stepDone === (place === 0)));

    const goes = 1 - during(time, "boardGoes");
    board.show(during(time, "boardComes") * goes);
    cards.show(during(time, "cardsFly") > 0 ? goes : 0);
    flights.forEach(({ card, x, y }, place) => {
      const far = 1 - during(time, "cardsFly", place * 0.016);
      dress(card, "transform", far > 0 ? `translate(${(x * far).toFixed(1)}px, ${(y * far).toFixed(1)}px)` : "");
      dress(card, "opacity", clamp((1 - far) * 5).toFixed(3));
    });
    // On a phone the columns go by until the one that needs the person is there.
    if (!isWide && time > 10 && time < 12) {
      for (const strip of [board, cards].map((screen) => screen.all<HTMLElement>("[data-scroll]").at(-1)!)) {
        const end = Number.parseFloat(strip.dataset.scroll!);
        strip.scrollLeft = mix(Math.max(0, end - 380), end, during(time, "columnsPass"));
      }
    }

    limits.show(during(time, "limitsCome") * (1 - during(time, "limitsGo")));
    dress(limits.part("page"), "transform", `translateY(${(-this.toOthers * during(time, "limitsPass")).toFixed(1)}px)`);
  }
}
