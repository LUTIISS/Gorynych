import { useMemo } from "react";
import { encode } from "uqr";
import { text } from "@/text";

/** Drawn as one path in the page itself: the link opens the Mac, so it must not go through anyone's service. */
export function QrCode({ value }: { value: string }) {
  const { path, size } = useMemo(() => {
    const code = encode(value, { ecc: "M", border: 2 });
    const cells = code.data.flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`M${x} ${y}h1v1h-1z`] : [])));
    return { path: cells.join(""), size: code.size };
  }, [value]);
  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label={text.devices.qr}
      shapeRendering="crispEdges"
      className="size-full rounded-lg bg-qr-paper text-qr-ink"
    >
      <path d={path} fill="currentColor" />
    </svg>
  );
}
