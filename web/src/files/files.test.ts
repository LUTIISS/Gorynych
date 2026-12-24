import { describe, expect, it } from "vitest";
import { kindText, sizeText } from "@/lib/size";
import { areMeant, choose, LARGEST } from "./offer";
import { isTiny, ratioOfMany, shapeOfOne } from "./shape";
import { between, kept, swiped, WHOLE, zoomed } from "./zoom";

const file = (name: string, size = 10) => ({ name, size }) as File;

describe("what is pasted", () => {
  it("is the words, when the clipboard has words and only a picture of them", () => {
    expect(areMeant([file("image.png")], "Итого 1200")).toBe(false);
    expect(areMeant([file("image.png")], "https://example.com/a и ещё слова")).toBe(false);
    expect(areMeant([], "")).toBe(false);
  });

  it("is the files, when the words are only their names, their places or the address of a picture", () => {
    expect(areMeant([file("image.png")], "")).toBe(true);
    expect(areMeant([file("image.png")], " \n")).toBe(true);
    expect(areMeant([file("a.png"), file("b.pdf")], "a.png\rb.pdf")).toBe(true);
    expect(areMeant([file("a.png")], "/Users/me/Desktop/a.png")).toBe(true);
    expect(areMeant([file("Снимок экрана.png")], "Снимок экрана")).toBe(true);
    expect(areMeant([file("a.png")], "a.png\nи подпись")).toBe(false);
    expect(areMeant([file("Чайка.png")], "Чайка.png".normalize("NFD"))).toBe(true);
    expect(areMeant([file("image.png")], "https://example.com/a.png")).toBe(true);
  });
});

describe("what goes beside a message", () => {
  const names = (count: number) => Array.from({ length: count }, (_, place) => file(`${place + 1}.png`));

  it("is all of it up to ten, and a word about the rest", () => {
    expect(choose({ files: names(10) }, 0)).toMatchObject({ files: { length: 10 }, refused: undefined });
    const { files, refused } = choose({ files: names(3) }, 9);
    expect(files.map(({ name }) => name)).toEqual(["1.png"]);
    expect(refused).toBe("К сообщению можно приложить до 10 файлов. Не вошли: «2.png» и «3.png».");
    expect(choose({ files: names(1) }, 12).files).toEqual([]);
  });

  it("is not too large, not empty and no folder", () => {
    const { files, refused } = choose({ files: [file("a", LARGEST), file("b", LARGEST + 1), file("c", 0)], folders: [{ name: "docs", inside: Promise.resolve([]) }] }, 0);
    expect(files.map(({ name }) => name)).toEqual(["a"]);
    expect(refused).toBe(
      "«docs»: папку приложить нельзя. Если она лежит на Mac, напиши путь. «b»: больше 30 МБ, столько не отправить. Если он лежит на Mac, напиши путь. «c»: внутри пусто.",
    );
  });

  it("has a name that can be read", () => {
    expect(choose({ files: [file("image.png")] }, 0).files[0]!.name).toMatch(/^Картинка \d\d\.\d\d\.png$/);
    expect(choose({ files: [file("Image.jpeg")] }, 0).files[0]!.name).toMatch(/^Картинка .*\.jpeg$/);
    expect(choose({ files: [file("image of a cat.png")] }, 0).files[0]!.name).toBe("image of a cat.png");
    expect(choose({ files: [file("й.png".normalize("NFD"))] }, 0).files[0]!.name).toBe("й.png");
  });

  it("says how large it is as the Finder does, and what kind it is", () => {
    expect([0, 999, 1000, 340_400, 999_499, 999_500, 1_240_000, 31_457_280].map(sizeText)).toEqual([
      "0 Б",
      "999 Б",
      "1 КБ",
      "340 КБ",
      "999 КБ",
      "1 МБ",
      "1,2 МБ",
      "31,5 МБ",
    ]);
    expect(["бриф.pdf", "архив.tar.gz", "Makefile", ".env", "макет.версия для печати"].map(kindText)).toEqual(["PDF", "GZ", "", "", ""]);
  });
});

describe("a picture in the chat", () => {
  it("stands whole, at most 320 px high and never larger than it is", () => {
    expect(shapeOfOne({ width: 1600, height: 900 })).toEqual({ ratio: 16 / 9, width: 569 });
    expect(shapeOfOne({ width: 300, height: 200 })).toEqual({ ratio: 1.5, width: 300 });
  });

  it("is cut when the whole of it would be a line, and can still be hit when it is tiny", () => {
    expect(shapeOfOne({ width: 1000, height: 10_000 })).toEqual({ ratio: 0.35, width: 112 });
    expect(shapeOfOne({ width: 4000, height: 100 }).ratio).toBe(4);
    expect(shapeOfOne({ width: 16, height: 16 })).toEqual({ ratio: 1, width: 56 });
    expect([isTiny({ width: 16, height: 400 }), isTiny({ width: 56, height: 56 })]).toEqual([true, false]);
  });

  it("shares one shape with the others of its message", () => {
    const [phone, desk] = [{ width: 390, height: 844 }, { width: 1600, height: 900 }];
    expect(ratioOfMany([phone, phone])).toBe(0.5);
    expect(ratioOfMany([desk, desk])).toBeCloseTo(16 / 9);
    expect(ratioOfMany([phone, desk])).toBeCloseTo(Math.sqrt((390 / 844) * (16 / 9)));
  });
});

describe("a picture over everything", () => {
  const stage = { width: 400, height: 800 };
  const whole = { width: 400, height: 200 };

  it("comes closer around a point and never becomes smaller than whole", () => {
    expect(zoomed(WHOLE, 2, { x: 100, y: 50 })).toEqual({ scale: 2, x: -100, y: -50 });
    const back = zoomed({ scale: 2, x: -100, y: -50 }, 1, { x: 100, y: 50 });
    expect(back).toEqual({ scale: 1, x: 0, y: 0 });
    expect(zoomed(WHOLE, 0.2, { x: 0, y: 0 }).scale).toBe(1);
    expect(zoomed(WHOLE, 500, { x: 0, y: 0 }).scale).toBe(12);
  });

  it("is not moved out of sight, and stays in the middle where there is room", () => {
    expect(kept({ scale: 2, x: 900, y: 900 }, whole, stage)).toEqual({ scale: 2, x: 200, y: 0 });
    expect(kept({ scale: 8, x: -5000, y: -5000 }, whole, stage)).toEqual({ scale: 8, x: -1400, y: -400 });
    expect(kept({ scale: 1, x: 30, y: 30 }, whole, stage)).toEqual({ scale: 1, x: 0, y: 0 });
  });

  it("goes to the next one with a swipe that is meant", () => {
    expect(between({ x: 0, y: 0 }, { x: 30, y: 40 })).toEqual({ x: 15, y: 20, distance: 50 });
    expect([swiped(-120, 900), swiped(120, 900)]).toEqual([1, -1]);
    expect([swiped(-40, 80), swiped(-40, 900), swiped(-10, 10)]).toEqual([1, undefined, undefined]);
  });
});
