import { describe, expect, it } from "vitest";
import type { Attachment, Extent } from "@/api/types";
import type { Drawing } from "./anew";
import { createWay, type Held } from "./way";

/** A pretend browser and a pretend Mac. What takes time waits until the test lets it go on. */
function desk() {
  type Waits = { what: string; signal: AbortSignal; go(answer?: unknown): void; fail(words: string): void };
  const waiting: Waits[] = [];
  const told: string[] = [];
  const lives = new Set<string>();
  const wait = <T>(what: string, signal: AbortSignal) =>
    new Promise<T>((resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason));
      waiting.push({ what, signal, go: (answer) => resolve(answer as T), fail: (words) => reject(new Error(words)) });
    });
  const rest = () => new Promise((resolve) => setTimeout(resolve));
  const way = createWay({
    isPicture: ({ type }) => type.startsWith("image/"),
    draw: (file, longest, signal) => wait(`draw ${file.name} ${longest}`, signal),
    send: (file, name, { extent, onShare, signal }) => {
      onShare(0.5);
      return wait(`send ${name}${extent ? ` ${extent.width}x${extent.height}` : ""}${file.size}`, signal);
    },
    copy: (id, { drawn }, signal) => wait(`copy ${id} ${drawn.width}x${drawn.height}`, signal),
    drop: (id) => told.push(`drop ${id}`),
    address(picture) {
      const address = `blob:${lives.size + 1} ${picture.size}`;
      lives.add(address);
      return address;
    },
    forget: (address) => lives.delete(address),
    hold: async (id, picture) => void told.push(`hold ${id} ${picture.size}`),
    isRefusal: (error) => (error as Error).message === "no",
    reason: (error) => (error as Error).message,
    changed: (place) => told.push(`changed ${place}`),
  });
  return {
    way,
    told,
    lives,
    waiting: () => waiting.map(({ what }) => what),
    /** What stands first goes on, or whatever begins with these words. */
    async let(what: string, answer?: unknown) {
      const at = waiting.findIndex((one) => one.what.startsWith(what));
      if (at === -1) throw new Error(`nobody waits for ${what}: ${waiting.map((one) => one.what)}`);
      const [one] = waiting.splice(at, 1);
      if (answer instanceof Error) one!.fail(answer.message);
      else one!.go(answer);
      await rest();
    },
    calledOff: () => waiting.filter(({ signal }) => signal.aborted).map(({ what }) => what),
    rest,
    at: (place: string): Held => way.held.get()[place] ?? { files: [] },
  };
}

const photo = (name: string, size = 3) => ({ file: new File(["x".repeat(size)], name, { type: "image/jpeg" }), name });
const paper = (name: string) => ({ file: new File(["text"], name, { type: "text/plain" }), name });
const drawing = (whole: Extent, drawn = whole, size = 1): Drawing => ({ whole, drawn, picture: new Blob(["y".repeat(size)]) });
const kept = (id: string, picture?: Extent): Attachment => ({ id, name: id, size: 3, picture });
const states = (held: Held) => held.files.map(({ state }) => state);

const large = { width: 4000, height: 3000 };
const small = { width: 2000, height: 1500 };

describe("the way of a file to the Mac", () => {
  it("begins with a look at a picture, and is done when the Mac has it", async () => {
    const d = desk();
    d.way.add("chat", [photo("a.jpg")]);
    expect(d.at("chat").files[0]).toMatchObject({ kind: "picture", state: "going", share: 0 });
    await d.let("draw a.jpg 480", drawing({ width: 800, height: 600 }));
    expect(d.at("chat").files[0]).toMatchObject({ extent: { width: 800, height: 600 }, share: 0.5 });
    expect(d.at("chat").files[0]!.look).toBeDefined();
    await d.let("send a.jpg 800x600", kept("A", { width: 800, height: 600 }));
    expect(d.at("chat").files[0]).toMatchObject({ state: "there", there: { id: "A" } });
    // It is shown from here, just as it came.
    expect(d.told).toContain("hold A 3");
    expect(d.waiting()).toEqual([]);
  });

  it("makes a copy only when the Mac cannot show what it has got", async () => {
    const d = desk();
    d.way.add("chat", [photo("a.jpg")]);
    await d.let("draw", drawing(large));
    await d.let("send a.jpg 4000x3000", kept("A"));
    await d.let("draw a.jpg 2000", drawing(large, small, 7));
    await d.let("copy A 2000x1500", kept("A", small));
    expect(d.at("chat").files[0]).toMatchObject({ state: "there", there: { picture: small } });
    expect(d.told).toContain("hold A 7");
  });

  it("ends as a plain file when the copy is not good for the Mac, or when nobody can draw it", async () => {
    const d = desk();
    d.way.add("chat", [photo("a.jpg"), photo("b.heic"), paper("c.txt")]);
    expect(d.at("chat").files.map(({ kind }) => kind)).toEqual(["picture", "picture", "file"]);
    await d.let("draw a.jpg 480", drawing(large));
    await d.let("draw b.heic 480", undefined);
    expect(d.at("chat").files[1]!.kind).toBe("file");
    await d.let("send a.jpg", kept("A"));
    await d.let("draw a.jpg 2000", drawing(large, small));
    await d.let("send c.txt", kept("C"));
    await d.let("send b.heic", kept("B"));
    await d.let("copy", new Error("no"));
    expect(states(d.at("chat"))).toEqual(["there", "there", "there"]);
    expect(d.at("chat").files[0]!.there!.picture).toBeUndefined();
  });

  it("opens one photo at a time and sends two, or a phone would give up", async () => {
    const d = desk();
    d.way.add("chat", ["a", "b", "c", "d"].map((name) => photo(name)));
    for (const name of ["a", "b", "c", "d"]) {
      expect(d.waiting().filter((what) => what.startsWith("draw"))).toEqual([`draw ${name} 480`]);
      await d.let(`draw ${name}`, drawing(small));
    }
    expect(d.waiting()).toHaveLength(2);
    await d.let("send a", kept("A", small));
    expect(d.waiting().map((what) => what.slice(0, 6))).toEqual(["send b", "send c"]);
  });

  it("is over for a file that the Mac has, though its bytes have stayed in a page that is gone", async () => {
    const d = desk();
    const extent = { width: 800, height: 600 };
    d.way.add("chat", [{ name: "a.jpg", there: kept("A", extent) }, { name: "b.pdf", there: kept("B") }]);
    await d.rest();
    expect(d.at("chat").files).toMatchObject([
      { name: "a.jpg", kind: "picture", size: 3, state: "there", there: { id: "A" } },
      { name: "b.pdf", kind: "file", size: 3, state: "there", there: { id: "B" } },
    ]);
    expect(d.waiting()).toEqual([]);
    expect(d.way.carried("chat").map(({ there }) => there?.id)).toEqual(["A", "B"]);
    d.way.takeBack("chat", d.at("chat").files[0]!.key);
    expect(d.told).toContain("drop A");
  });

  it("goes on where it broke, with one file or with all of them", async () => {
    const d = desk();
    d.way.add("chat", [photo("a"), paper("b"), paper("c")]);
    await d.let("send b", new Error("away"));
    await d.let("send c", new Error("away"));
    await d.let("draw a", drawing(large));
    await d.let("send a", kept("A"));
    await d.let("draw a 2000", drawing(large, small));
    await d.let("copy A", new Error("away"));
    expect(d.at("chat").files.map(({ state, problem }) => [state, problem])).toEqual(Array(3).fill(["failed", "away"]));

    d.way.again("chat", d.at("chat").files[1]!.key);
    await d.rest();
    expect([states(d.at("chat")), d.waiting()]).toEqual([["failed", "going", "failed"], ["send b4"]]);
    d.way.again("chat");
    await d.rest();
    // The photo itself has arrived, and only its copy is made once more.
    expect(d.waiting()).toEqual(["send b4", "draw a 2000", "send c4"]);
  });

  it("is given up when the person takes the file back, and the Mac need not keep it", async () => {
    const d = desk();
    d.way.add("chat", [photo("a"), paper("b")]);
    await d.let("send b", kept("B"));
    const [a, b] = d.at("chat").files;
    d.way.takeBack("chat", a!.key);
    d.way.takeBack("chat", b!.key);
    expect(d.calledOff()).toEqual(["draw a 480"]);
    expect(d.told).toContain("drop B");
    expect(d.at("chat").files).toEqual([]);
    await d.rest();
    expect(d.way.held.get()).toEqual({});
  });
});

describe("files on their way", () => {
  it("go along with the message, and it hears when nothing is on its way any more", async () => {
    const d = desk();
    d.way.add("chat", [paper("a"), paper("b")]);
    d.way.hand("chat", "message");
    // The next message begins with nothing.
    d.way.add("chat", [paper("c")]);
    let settled: string[] | undefined;
    void d.way.settled("message").then((files) => (settled = files.map(({ state }) => state)));
    await d.let("send a", kept("A"));
    expect(settled).toBeUndefined();
    await d.let("send b", new Error("away"));
    expect(settled).toEqual(["there", "failed"]);
    expect(states(d.at("chat"))).toEqual(["going"]);
  });

  it("move into another window: what has arrived stays on the Mac, the rest begins anew there", async () => {
    const [page, own] = [desk(), desk()];
    page.way.add("chat", [photo("a"), paper("b")]);
    await page.let("draw a", drawing(small));
    await page.let("send a", kept("A", small));
    const files = page.way.carried("chat");
    page.way.letGo("chat");
    expect(page.calledOff()).toEqual(["send b4"]);
    expect(page.told.filter((what) => what.startsWith("drop"))).toEqual([]);
    expect(page.lives.size).toBe(0);

    own.way.add("chat", files);
    expect(states(own.at("chat"))).toEqual(["there", "going"]);
    expect(own.waiting()).toEqual(["draw a 480", "send b4"]);
    await own.let("draw a", drawing(small));
    expect(own.at("chat").files[0]!.look).toBeDefined();
    expect(own.waiting()).toEqual(["send b4"]);
  });

  it("tell of every change that the other window has to know, and not of every step", async () => {
    const d = desk();
    d.way.add("chat", [paper("a")]);
    expect(d.told).toEqual(["changed chat"]);
    await d.let("send a", kept("A"));
    expect(d.told).toEqual(["changed chat", "changed chat"]);
  });

  it("carry a word about what was not taken until something else is chosen", () => {
    const d = desk();
    d.way.add("chat", [], "«film.mov»: больше 30 МБ");
    expect(d.at("chat")).toEqual({ files: [], refused: "«film.mov»: больше 30 МБ" });
    d.way.add("chat", [paper("a")]);
    expect(d.at("chat").refused).toBeUndefined();
    d.way.add("chat", [], "«ещё.mov»: больше 30 МБ");
    d.way.hand("chat", "message");
    expect(d.way.held.get()).toEqual({ message: { files: [expect.objectContaining({ name: "a" })] } });
  });
});
