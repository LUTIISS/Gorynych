import { type ReactNode, useId } from "react";
import { text } from "@/text";
import { CompanionsShelf } from "./companions-shelf";
import { IconsShelf } from "./icons-shelf";
import { Mirror } from "./mirror";
import { ThemesShelf } from "./themes-shelf";

/** What the app wears: a mirror that shows all of it together, and a shelf for each kind. A press puts something on at once. */
export default function Wardrobe() {
  const words = text.wardrobe;
  return (
    <div className="flex flex-col gap-10 md:gap-12">
      <Mirror />
      <Shelf id="themes" title={words.themes}>
        <ThemesShelf />
      </Shelf>
      <Shelf id="companions" title={words.companions}>
        <CompanionsShelf />
      </Shelf>
      <Shelf id="icons" title={words.icons}>
        <IconsShelf />
      </Shelf>
    </div>
  );
}

function Shelf({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  const name = useId();
  return (
    // How much goes beside each other depends on the page: the lists at its left take their part of the window.
    <section data-setting={id} aria-labelledby={name} className="@container">
      <h2 id={name} className="mb-3 text-title font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}
