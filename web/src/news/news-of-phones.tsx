import { useCallback, useEffect, useState } from "react";
import { readNewsOfPhones, tryNews } from "@/api/calls";
import { problemText } from "@/api/request";
import type { PhoneNews } from "@/api/types";
import { Button } from "@/components/ui/button";
import { useNow } from "@/lib/hooks";
import { howItWent, isTaken, whenAndWhat } from "@/news/sent";
import { text } from "@/text";

/** For the Mac: which phones get news, what has become of the last one, and one to try. */
export function NewsOfPhones() {
  const words = text.news;
  const [phones, setPhones] = useState<PhoneNews[]>();
  const look = useCallback(async () => setPhones(await readNewsOfPhones()), []);
  useEffect(() => {
    const again = () => void look().catch(() => {});
    again();
    window.addEventListener("focus", again);
    return () => window.removeEventListener("focus", again);
  }, [look]);
  if (!phones) return null;
  if (phones.length === 0) return <p className="max-w-read text-small text-muted-foreground">{words.noPhones}</p>;
  return (
    <ul className="flex flex-col gap-4">
      {phones.map((phone) => (
        <Phone key={phone.id} phone={phone} onTried={look} />
      ))}
    </ul>
  );
}

function Phone({ phone, onTried }: { phone: PhoneNews; onTried(): Promise<void> }) {
  const words = text.news;
  const now = useNow();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const { id, name, on, last } = phone;
  const start = async () => {
    if (busy) return;
    setBusy(true);
    setProblem(undefined);
    await tryNews(id)
      .then(onTried)
      .catch((error) => setProblem(problemText(error)));
    setBusy(false);
  };
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <div className="min-w-0 flex-1 basis-60">
        <p className="font-medium">{name}</p>
        <div role="status" className="text-small text-muted-foreground">
          {on ? null : <p>{words.offThere}</p>}
          {last ? (
            <>
              <p>{whenAndWhat(last, now)}</p>
              <p>{last.what === "try" && isTaken(last) ? words.lookThere(name) : howItWent(last)}</p>
            </>
          ) : on ? (
            <p>{words.neverThere}</p>
          ) : null}
        </div>
        {problem === undefined ? null : (
          <p role="alert" className="text-small text-danger">
            {words.failed(problem)}
          </p>
        )}
      </div>
      {on ? (
        <Button aria-disabled={busy} onClick={() => void start()}>
          {words.try}
        </Button>
      ) : null}
    </li>
  );
}
