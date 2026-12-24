import type { Page } from "@playwright/test";

/** The share of points that do not have the most frequent color: nothing in a plain picture, more where something stands. */
export const detail = (page: Page, one: Buffer): Promise<number> =>
  page.evaluate(async (one) => {
    const bytes = Uint8Array.from(atob(one), (letter) => letter.charCodeAt(0));
    const picture = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const context = new OffscreenCanvas(picture.width, picture.height).getContext("2d")!;
    context.drawImage(picture, 0, 0);
    const { data } = context.getImageData(0, 0, picture.width, picture.height);
    const bright = Array.from({ length: data.length / 4 }, (_, place) => data[place * 4]! + data[place * 4 + 1]! + data[place * 4 + 2]!);
    const often = new Map<number, number>();
    for (const value of bright) often.set(value, (often.get(value) ?? 0) + 1);
    const [usual] = [...often].reduce((a, b) => (b[1] > a[1] ? b : a));
    return bright.filter((value) => Math.abs(value - usual) > 12).length / bright.length;
  }, one.toString("base64"));

/** The share of points that look different in two pictures. Any open page can count them. */
export const difference = (page: Page, one: Buffer, other: Buffer): Promise<number> =>
  page.evaluate(
    async ([one, other]) => {
      const points = async (data: string) => {
        const bytes = Uint8Array.from(atob(data), (letter) => letter.charCodeAt(0));
        const picture = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
        const canvas = document.createElement("canvas");
        [canvas.width, canvas.height] = [picture.width, picture.height];
        const context = canvas.getContext("2d")!;
        context.drawImage(picture, 0, 0);
        return context.getImageData(0, 0, picture.width, picture.height).data;
      };
      const [a, b] = [await points(one), await points(other)];
      if (a.length !== b.length) return 1;
      let differs = 0;
      for (let place = 0; place < a.length; place += 4) {
        const far = Math.max(...[0, 1, 2].map((part) => Math.abs(a[place + part]! - b[place + part]!)));
        if (far > 12) differs += 1;
      }
      return differs / (a.length / 4);
    },
    [one.toString("base64"), other.toString("base64")] as const,
  );
