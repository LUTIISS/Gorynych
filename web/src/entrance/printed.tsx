import { type ReactNode, useEffect } from "react";
import { createPortal } from "react-dom";

/** Stands on the page and is seen by nobody but the printer, which sees nothing else (`data-printed` in index.css). */
export function Printed({ children }: { children: ReactNode }) {
  useEffect(() => {
    document.documentElement.dataset.prints = "";
    return () => {
      delete document.documentElement.dataset.prints;
    };
  }, []);
  return createPortal(<div data-printed>{children}</div>, document.body);
}
