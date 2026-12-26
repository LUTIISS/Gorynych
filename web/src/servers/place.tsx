import { onThisMac } from "@/lib/link";

/** Where a server is found. On a phone `localhost` is the phone, and there would be nobody. */
export function Place({ port }: { port: number }) {
  const place = `localhost:${port}`;
  if (!onThisMac()) return <span className="tabular-nums">{place}</span>;
  return (
    <a
      href={`http://${place}`}
      target="_blank"
      rel="noreferrer"
      className="relative rounded-sm text-primary-text tabular-nums hover:underline pointer-coarse:-my-3.25 pointer-coarse:py-3.25"
    >
      {place}
    </a>
  );
}
