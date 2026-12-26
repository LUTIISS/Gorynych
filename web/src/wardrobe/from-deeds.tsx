import type { ReactNode } from "react";
import { Link } from "wouter";
import { Labelled } from "@/settings/parts";
import { text } from "@/text";

/** The part of a shelf that fills by itself, and where one sees by what. */
export function FromDeeds({ children }: { children: ReactNode }) {
  const words = text.wardrobe;
  return (
    <Labelled
      label={words.fromDeeds}
      hint={
        <>
          {words.fromDeedsHint}{" "}
          <Link href="/chronicle" className="rounded-sm text-foreground underline decoration-current/45 underline-offset-4 pointer-coarse:py-3.25">
            {words.toChronicle}
          </Link>
        </>
      }
    >
      {children}
    </Labelled>
  );
}
