import { type PointerEvent, useId, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { CALM, useMedia } from "@/lib/hooks";
import { laid, type Laid, OUTLINE, PEARLS } from "./biscuit";
import type { DeedId } from "./deeds";
import { type High, pictures } from "./pictures";

const ON_ITS_PLANE = { viewBox: "-500 -500 1000 1000", "aria-hidden": true, className: "absolute inset-0 size-full overflow-visible" } as const;
const how = (pour: Laid) => ({ d: pour.d, fillRule: "evenodd", transform: `matrix(${pour.matrix.map((one) => Math.round(one * 1e4) / 1e4).join(" ")})` }) as const;

/**
 * A gingerbread as it lies on the shelf: flat, and quiet. Under the pointer it turns its face to it, and every part of the picture moves by how high it
 * lies, with the light going over it. All of that is moved and nothing is drawn anew (biscuit.css). `isStill`: as small as a letter it only lies there.
 */
export function Biscuit({ id, isStill, className }: { id: DeedId; isStill?: boolean; className?: string }) {
  const all = useMemo(() => laid(pictures[id]), [id]);
  const [isLit, setLit] = useState(false);
  const lean = useLean(() => setLit(true));
  const outline = useId();
  return (
    <span {...(isStill ? undefined : lean)} data-biscuit={id} className={cn("biscuit", className)}>
      <span className="biscuit-tilt">
        <svg {...ON_ITS_PLANE} data-part="under">
          <path d={OUTLINE} transform="translate(0 22)" className="fill-(--biscuit-shade)" />
        </svg>
        <svg {...ON_ITS_PLANE}>
          <path d={OUTLINE} transform="translate(0 9)" fill="#6a391a" />
          <path d={OUTLINE} fill="#8a4d26" />
        </svg>
        <svg {...ON_ITS_PLANE} data-part="pearls">
          <path d={PEARLS} fill="#fff6ea" />
        </svg>
        {([0, 1, 2] as const).map((high) => (
          <Layer key={high} high={high} pours={all.filter((pour) => pour.high === high)} />
        ))}
        {/* From the first time on that a pointer has come: most of them never need a lamp, and it is much larger than they are */}
        {isLit ? (
          <>
            {/* The light stays on the dough, wherever it lies */}
            <svg aria-hidden="true" className="absolute size-0">
              <clipPath id={outline} clipPathUnits="objectBoundingBox">
                <path d={OUTLINE} transform="translate(.5 .5) scale(.001)" />
              </clipPath>
            </svg>
            <span className="biscuit-light animate-fade-in" style={{ clipPath: `url("#${outline}")` }}>
              <span />
            </span>
          </>
        ) : null}
      </span>
    </span>
  );
}

/** What lies at one height, and under it the shadow, which stays on the dough. */
function Layer({ high, pours }: { high: High; pours: Laid[] }) {
  if (pours.length === 0) return null;
  return (
    <>
      <svg {...ON_ITS_PLANE} data-cast={high}>
        {pours.map((pour, place) => (
          <path key={place} {...how(pour)} fill="#2d1206" />
        ))}
      </svg>
      <svg {...ON_ITS_PLANE} data-part={high}>
        {pours.map((pour, place) => (
          <path key={place} {...how(pour)} fill={pour.color} opacity={pour.isPale ? 0.5 : undefined} />
        ))}
      </svg>
    </>
  );
}

/** Still in the oven: the print of its picture in pale dough, which browns on the way. `baked` from 0 to 1. */
export function Dough({ id, baked, className }: { id: DeedId; baked: number; className?: string }) {
  const all = useMemo(() => laid(pictures[id]), [id]);
  const dough = `color-mix(in srgb, #8a4d26 ${Math.round(baked * 100)}%, #dabd97)`;
  const print = `color-mix(in srgb, #5a2f14 26%, ${dough})`;
  return (
    <span className={cn("relative block aspect-square", className)}>
      <svg {...ON_ITS_PLANE}>
        <path d={OUTLINE} transform="translate(0 22)" className="fill-(--biscuit-shade)" />
        <path d={OUTLINE} transform="translate(0 9)" fill={print} />
        <path d={OUTLINE} fill={dough} />
        <g fill={print}>
          <path d={PEARLS} />
          {all.map((pour, place) => (
            <path key={place} {...how(pour)} />
          ))}
        </g>
      </svg>
    </span>
  );
}

/** Where the pointer is over it, from -1 to 1. A finger only presses, and nothing moves for whoever does not want that. */
function useLean(onNear: () => void) {
  const box = useRef<DOMRect>(undefined);
  const isStill = useMedia(CALM);
  const part = (value: number) => Math.max(-1, Math.min(1, value)).toFixed(3);
  return {
    onPointerEnter: ({ pointerType, currentTarget }: PointerEvent<HTMLSpanElement>) => {
      if (pointerType !== "mouse" || isStill) return;
      box.current = currentTarget.getBoundingClientRect();
      currentTarget.dataset.near = "";
      onNear();
    },
    onPointerMove: ({ clientX, clientY, currentTarget }: PointerEvent<HTMLSpanElement>) => {
      const { left, top, width, height } = box.current ?? {};
      if (left === undefined || !width || !height) return;
      currentTarget.style.setProperty("--x", part(((clientX - left) / width) * 2 - 1));
      currentTarget.style.setProperty("--y", part(((clientY - top!) / height) * 2 - 1));
    },
    onPointerLeave: ({ currentTarget }: PointerEvent<HTMLSpanElement>) => {
      box.current = undefined;
      delete currentTarget.dataset.near;
    },
  };
}
