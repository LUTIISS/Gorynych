import { crc32, deflateSync } from "node:zlib";

/** The ground is matt: a fine grain, and very wide, hardly visible clouds, so that a large screen does not look empty. */

/** Always the same picture, so that a build does not change without a reason. */
function chance(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** Grey with a see-through part, eight bits each. */
function png(size: number, point: (x: number, y: number) => [grey: number, alpha: number]): Buffer {
  const rows = Buffer.alloc(size * (size * 2 + 1));
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) rows.set(point(x, y), y * (size * 2 + 1) + 1 + x * 2);
  }
  const chunk = (kind: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(kind, "latin1"), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0);
  head.writeUInt32BE(size, 4);
  head.set([8, 4, 0, 0, 0], 8);
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const points = deflateSync(rows, { level: 9 });
  return Buffer.concat([signature, chunk("IHDR", head), chunk("IDAT", points), chunk("IEND", Buffer.alloc(0))]);
}

/** Light and dark specks, one for each point of a fine screen. Few steps of strength keep the file small. */
export function grain(): Buffer {
  const next = chance(7);
  return png(208, () => {
    const value = next() + next() + next() - 1.5;
    const strength = Math.min(3, Math.round(Math.abs(value) * 2.6)) * 8;
    return [value > 0 && strength > 0 ? 255 : 0, strength];
  });
}

/** Two layers of soft spots that fit together at the edges. */
export function mottle(): Buffer {
  const SIZE = 128;
  const layer = (cells: number, seed: number) => {
    const next = chance(seed);
    const values = Array.from({ length: cells * cells }, next);
    const at = (x: number, y: number) => values[((y + cells) % cells) * cells + ((x + cells) % cells)]!;
    const soft = (share: number) => share * share * (3 - 2 * share);
    return (x: number, y: number) => {
      const [u, v] = [(x / SIZE) * cells, (y / SIZE) * cells];
      const [i, j] = [Math.floor(u), Math.floor(v)];
      const [a, b] = [soft(u - i), soft(v - j)];
      const upper = at(i, j) * (1 - a) + at(i + 1, j) * a;
      const lower = at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a;
      return upper * (1 - b) + lower * b;
    };
  };
  const [large, small] = [layer(5, 11), layer(13, 23)];
  return png(SIZE, (x, y) => {
    const value = large(x, y) * 0.7 + small(x, y) * 0.3 - 0.5;
    return [value > 0 ? 255 : 0, Math.round(Math.min(1, Math.abs(value) * 2) * 7)];
  });
}
