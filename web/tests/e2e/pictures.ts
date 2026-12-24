import { crc32, deflateSync } from "node:zlib";
import type { Page } from "@playwright/test";

export type Color = readonly [red: number, green: number, blue: number];

export interface Area {
  at: readonly [x: number, y: number, width: number, height: number];
  color: Color;
}

function chunk(kind: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(kind, "latin1"), data]);
  const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
  length.writeUInt32BE(data.length);
  sum.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, sum]);
}

/** A real PNG with nothing in it but plain areas: as large as one likes, and yet only a few kilobytes. */
export function png(width: number, height: number, ground: Color = [240, 240, 243], areas: Area[] = []): Buffer {
  const rows = Buffer.alloc(height * (1 + width * 3));
  for (let y = 0; y < height; y += 1) {
    const start = y * (1 + width * 3) + 1;
    const line = areas.filter(({ at: [, top, , tall] }) => y >= top && y < top + tall);
    for (let x = 0; x < width; x += 1) {
      const color = line.findLast(({ at: [left, , wide] }) => x >= left && x < left + wide)?.color ?? ground;
      rows.set(color, start + x * 3);
    }
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  // Eight bits for a color, three colors.
  head.set([8, 2], 8);
  return Buffer.concat([
    Buffer.from("\x89PNG\r\n\x1a\n", "latin1"),
    chunk("IHDR", head),
    chunk("IDAT", deflateSync(rows)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** How large a PNG is, by its own words. */
export const sizeOf = (bytes: Buffer) => ({ width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) });

/**
 * A photo of a camera that was turned by a quarter: its pixels lie, and a word beside them says how to stand them up. As it
 * lies, it is red at the left and blue at the right.
 */
export async function onItsSide(page: Page, width: number, height: number): Promise<Buffer> {
  const letters = await page.evaluate(
    async ([width, height]) => {
      const canvas = Object.assign(document.createElement("canvas"), { width, height });
      const context = canvas.getContext("2d")!;
      context.fillStyle = "red";
      context.fillRect(0, 0, width / 2, height);
      context.fillStyle = "blue";
      context.fillRect(width / 2, 0, width / 2, height);
      return canvas.toDataURL("image/jpeg", 0.8).split(",")[1]!;
    },
    [width, height] as const,
  );
  const lying = Buffer.from(letters, "base64");
  const word = Buffer.from([
    ...[0xff, 0xe1, 0, 34, ...Buffer.from("Exif\0\0", "latin1")],
    ...[...Buffer.from("MM", "latin1"), 0, 42, 0, 0, 0, 8, 0, 1],
    // The way up, one number: to be turned by a quarter to the right.
    ...[0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0],
  ]);
  return Buffer.concat([lying.subarray(0, 2), word, lying.subarray(2)]);
}
