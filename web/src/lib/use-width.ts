import { useLayoutEffect, useRef, useState } from "react";

/** How wide a part of the page is: the sidebar may be folded, and a window of the app has any size. */
export function useWidth() {
  const page = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const box = page.current;
    if (!box) return;
    setWidth(box.clientWidth);
    const size = new ResizeObserver(() => setWidth(box.clientWidth));
    size.observe(box);
    return () => size.disconnect();
  }, []);
  return [page, width] as const;
}
