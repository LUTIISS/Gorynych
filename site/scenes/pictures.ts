import type { Page } from "@playwright/test";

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
