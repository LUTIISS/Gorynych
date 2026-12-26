import { onThisMac } from "@/lib/link";
import { openSite, showsSites } from "./site";

const link = "relative rounded-sm text-primary-text tabular-nums hover:underline pointer-coarse:-my-3.25 pointer-coarse:py-3.25";

/** Where a server is found. On another device `localhost` is that device itself, so there the Mac hands the site over. */
export function Place({ port, projectId }: { port: number; projectId: string | undefined }) {
  const place = `localhost:${port}`;
  if (onThisMac()) {
    return (
      <a href={`http://${place}`} target="_blank" rel="noreferrer" className={link}>
        {place}
      </a>
    );
  }
  if (!projectId || !showsSites()) return <span className="tabular-nums">{place}</span>;
  return (
    <button type="button" onClick={() => void openSite(projectId, { port, way: "/" })} className={link}>
      {place}
    </button>
  );
}
