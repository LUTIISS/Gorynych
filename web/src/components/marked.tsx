import { type Mark, piecesOf } from "@/lib/words";

/** A text with the found words marked. */
export function Marked({ text, marks }: { text: string; marks: Mark[] }) {
  return piecesOf(text, marks).map((piece, place) =>
    piece.marked ? (
      <mark key={place} className="rounded-sm bg-primary-tint font-medium text-primary-text">
        {piece.text}
      </mark>
    ) : (
      piece.text
    ),
  );
}
