import { kindText, sizeText } from "@/lib/size";

/** The name of a file, and below it what kind it is and how large. */
export function FileWords({ name, size }: { name: string; size: number }) {
  const kind = kindText(name);
  return (
    <span className="flex min-w-0 flex-col text-small">
      <span className="truncate font-medium text-foreground">{name}</span>
      <span className="flex gap-1.5 text-muted-foreground">
        {kind ? <span>{kind}</span> : null}
        <span className="whitespace-nowrap tabular-nums">{sizeText(size)}</span>
      </span>
    </span>
  );
}
