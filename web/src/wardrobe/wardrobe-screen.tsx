import { type ReactNode, useId } from "react";
import { Screen } from "@/shell/screen";
import { text } from "@/text";
import { CompanionsShelf } from "./companions-shelf";
import { IconsShelf } from "./icons-shelf";
import { Mirror } from "./mirror";
import { ThemesShelf } from "./themes-shelf";

/** What the app wears: a mirror that shows all of it together, and a shelf for each kind. A press puts something on at once. */
export default function WardrobeScreen() {
  const words = text.wardrobe;
  return (
    <Screen title={words.title} back="/settings" isDeep>
      <div className="flex flex-col gap-10 md:gap-12">
        <Mirror />
        <Shelf title={words.themes}>
          <ThemesShelf />
        </Shelf>
        <Shelf title={words.companions}>
          <CompanionsShelf />
        </Shelf>
        <Shelf title={words.icons}>
          <IconsShelf />
        </Shelf>
      </div>
    </Screen>
  );
}

function Shelf({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="mb-3 text-title font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}
