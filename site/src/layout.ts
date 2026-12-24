/**
 * Where everything stands on the stage, for any size of the browser. Only numbers, so it is known before the first paint.
 */

/** A frame on the stage, in CSS pixels. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  /** The roundness of its corners. */
  r: number;
}

/** Which interface is in the window: that of the Mac or that of the phone. */
export type Face = "wide" | "phone";

export interface Layout {
  width: number;
  height: number;
  /** Words beside the window, or above it. */
  beside: boolean;
  face: Face;
  /** The size of the interface compared with the real one. */
  scale: number;
  window: Box;
  /** Above the window the words need less room after the first screen, because the head of the page is gone. */
  lift: number;
  /** The phone, and how large its interface is. Its lower part may lie outside. */
  phone: Box & { scale: number };
  /** What the window folds up into. */
  sheet: Box;
  /** The camp at the end: where its fire burns, and how large a ninth of a neck is there. */
  camp: { x: number; part: number };
  /** The lower edge of the last scene, where they lie. It is measured (film.ts), and so is where the words above them end. */
  ground: number;
  ends: [right: number, bottom: number][];
  /** A ninth of the width of a neck (necks.ts). */
  part: number;
  pad: number;
  /** The room for the words. */
  words: { width: number; top: number };
  /** The room for the bars, above the window. */
  strip: number;
}

/** The interfaces were taken down at these widths. */
export const faceWidth: Record<Face, number> = { wide: 1060, phone: 390 };
export const PHONE_HEIGHT = 844;

const clamp = (low: number, value: number, high: number) => Math.min(high, Math.max(low, value));

export function layoutOf(width: number, height: number): Layout {
  const onItsSide = height <= 500 && width >= 600;
  const beside = onItsSide || (width >= 1180 && height > 500);
  const face: Face = !onItsSide && width >= 700 ? "wide" : "phone";
  const natural = faceWidth[face];

  if (beside && face === "wide") {
    // On a very wide screen the words and the window stay together in the middle, and only the bars go on to the edge.
    const spare = Math.max(0, width - 2080) / 2;
    const pad = clamp(32, width * 0.04, 84) + spare;
    const words = clamp(300, width * 0.262, 500);
    const gap = clamp(34, width * 0.032, 72);
    const right = clamp(20, width * 0.022, 56) + spare;
    const above = clamp(72, height * 0.125, 130);
    const below = clamp(24, height * 0.05, 64);
    const free = { w: width - pad - words - gap - right, h: height - above - below };
    const scale = Math.min(free.w / natural, free.h / 640, 1.5);
    const w = natural * scale;
    const h = Math.min(free.h, 740 * scale);
    const window = { x: width - right - w, y: above + (free.h - h) / 2, w, h, r: 16 * Math.max(0.85, scale) };
    const phoneScale = Math.min(0.96, (free.h + below * 0.3 - 20) / PHONE_HEIGHT);
    const middle = window.x + w / 2;
    const phoneWidth = faceWidth.phone * phoneScale;
    const side = clamp(170, width * 0.17, 300);
    return {
      width,
      height,
      beside,
      face,
      scale,
      window,
      lift: 0,
      phone: {
        x: middle - phoneWidth / 2,
        y: above + 10,
        w: phoneWidth,
        h: PHONE_HEIGHT * phoneScale,
        r: 55 * phoneScale,
        scale: phoneScale,
      },
      sheet: { x: middle - side / 2, y: height * 0.42 - side / 2, w: side, h: side, r: (side * 7) / 32 },
      camp: { x: window.x + 24, part: clamp(2.8, height * 0.0051, 5) },
      ground: height,
      ends: [],
      part: above * 0.0206,
      pad,
      words: { width: words, top: clamp(96, height * 0.5 - 148, 460) },
      strip: above,
    };
  }

  if (beside) {
    // A phone on its side: the words on the left, and the interface of the phone runs out at the bottom.
    const pad = 24;
    const above = 46;
    const w = clamp(270, width * 0.42, 370);
    const scale = w / natural;
    const x = width - pad - w;
    const window = { x, y: above, w, h: height - above + 140, r: 20 };
    return {
      width,
      height,
      beside,
      face,
      scale,
      window,
      lift: 0,
      phone: { x: x + 8, y: above + 8, w: w - 16, h: PHONE_HEIGHT * ((w - 16) / natural), r: 46, scale: (w - 16) / natural },
      sheet: { x: x + w / 2 - 60, y: height / 2 - 60, w: 120, h: 120, r: (120 * 7) / 32 },
      camp: { x: x + 16, part: 2.2 },
      ground: height,
      ends: [],
      part: above * 0.0206,
      pad,
      words: { width: width - pad * 3 - w, top: 84 },
      strip: above,
    };
  }

  // The words above the window.
  const isTablet = face === "wide";
  const pad = isTablet ? clamp(28, width * 0.045, 56) : clamp(18, width * 0.052, 28);
  const side = isTablet ? pad : 12;
  const w = width - side * 2;
  const scale = w / natural;
  const strip = isTablet ? clamp(80, height * 0.1, 104) : clamp(60, height * 0.104, 84);
  // On a tablet one line of the heading and two or three below it, on a phone two and up to four.
  const words = isTablet ? 216 : 246;
  const y = words + strip;
  const lift = isTablet ? 40 : 44;
  const free = height - y;
  // On a high screen the window ends before the screen does, on a low one it runs out at the bottom.
  const most = isTablet ? 1040 * scale : 760 * scale;
  // The bars of a browser on a phone come and go, and the window has to reach the edge without them as well.
  const h = free - pad > most ? most : free + 140;
  const phoneWidth = isTablet ? Math.min(380, w) : w - 18;
  const phoneScale = phoneWidth / faceWidth.phone;
  const sheet = isTablet ? 180 : clamp(84, height * 0.18, 140);
  return {
    width,
    height,
    beside,
    face,
    scale,
    window: { x: side, y, w, h, r: isTablet ? 16 : 22 },
    lift,
    phone: {
      x: (width - phoneWidth) / 2,
      y: y - lift + 9,
      w: phoneWidth,
      h: PHONE_HEIGHT * phoneScale,
      r: 54 * phoneScale,
      scale: phoneScale,
    },
    sheet: { x: pad, y: 0, w: sheet, h: sheet, r: (sheet * 7) / 32 },
    camp: isTablet ? { x: width * 0.2, part: clamp(3.2, (height - 560) * 0.0104, width * 0.0078) } : { x: width * 0.27, part: width * 0.0075 },
    ground: height,
    ends: [],
    part: strip * 0.0206,
    pad,
    words: { width: width - pad * 2, top: isTablet ? 86 : 68 },
    strip,
  };
}

/** The numbers the styles need, for the first paint and after each turn of the phone. */
export function apply(layout: Layout) {
  const root = document.documentElement;
  const { window: box, words } = layout;
  const set = (name: string, value: number, unit = "px") => root.style.setProperty(name, value.toFixed(3) + unit);
  root.dataset.face = layout.face;
  root.dataset.words = layout.beside ? "beside" : "above";
  set("--x", box.x);
  set("--y", box.y);
  set("--w", box.w);
  set("--h", box.h);
  set("--r", box.r);
  set("--seen", Math.min(box.h, layout.height - box.y));
  set("--scale", layout.scale, "");
  set("--pad", layout.pad);
  set("--words", words.width);
  set("--top", words.top);
  set("--strip", layout.strip);
  set("--lift", layout.lift);
  set("--nest", layout.sheet.h);
  set("--fire-x", layout.camp.x);
  set("--part", layout.camp.part);
}
