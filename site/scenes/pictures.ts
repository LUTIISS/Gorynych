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

/**
 * The share of points that look different in two pictures. Any open page can count them. A letter that stands half a pixel aside is the same to
 * every eye, and where it comes to stand is up to the browser: so a point also counts as there when the other picture has it right beside.
 */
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
        return context.getImageData(0, 0, picture.width, picture.height);
      };
      const [first, second] = [await points(one), await points(other)];
      if (first.data.length !== second.data.length) return 1;
      type Points = typeof first.data;
      const isSame = (a: Points, at: number, b: Points, there: number) =>
        [0, 1, 2].every((part) => Math.abs(a[at + part]! - b[there + part]!) <= 12);
      const { width } = first;
      const around = [-2, -1, 0, 1, 2].flatMap((down) => [-2, -1, 0, 1, 2].map((aside) => 4 * (down * width + aside)));
      const isNear = (a: Points, at: number, b: Points) => around.some((step) => b[at + step] !== undefined && isSame(a, at, b, at + step));
      const [a, b] = [first.data, second.data];
      let differs = 0;
      for (let at = 0; at < a.length; at += 4) {
        if (!isSame(a, at, b, at) && !(isNear(a, at, b) && isNear(b, at, a))) differs += 1;
      }
      return differs / (a.length / 4);
    },
    [one.toString("base64"), other.toString("base64")] as const,
  );

/**
 * A picture of the page as it stands now, and the share of it that looks different from the one it should look like. Once in a while Chrome puts a
 * picture together from four copies of its first quarter. Such a one is taken again, and the next one is right.
 */
export async function compared(page: Page, real: Buffer): Promise<{ again: Buffer; share: number }> {
  const take = async () => {
    const again = await page.screenshot({ animations: "disabled" });
    return { again, share: await difference(page, real, again) };
  };
  const first = await take();
  return first.share > 0.1 ? take() : first;
}
