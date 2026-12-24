import { useState } from "react";
import { fetchVoiceModel } from "@/api/calls";
import { problemText } from "@/api/request";
import { Button } from "@/components/ui/button";
import { change, useData } from "@/state/data";
import { text } from "@/text";

const MEGABYTE = 1_000_000;

/** Whether the Mac can write speech down, and the way to teach it. The same in the window at the microphone and in the settings. */
export function ModelState() {
  const { ready, borrowed, fetched, problem, size } = useData((data) => data.voice);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string>();
  const words = text.voice.model;

  const fetch = async () => {
    setBusy(true);
    setRefused(undefined);
    try {
      const voice = await fetchVoiceModel();
      change(() => ({ voice }));
      // The model is here, and it is the program that is missing.
      if (!voice.ready && voice.fetched === undefined && voice.problem === undefined) setRefused(words.notInBuild);
    } catch (error) {
      setRefused(problemText(error));
    }
    setBusy(false);
  };

  if (ready && !borrowed) {
    return (
      <p role="status" className="text-small text-soft-foreground">
        {words.ready}
      </p>
    );
  }
  if (fetched !== undefined) {
    return (
      <div className="flex flex-col gap-2 text-small">
        <div
          role="progressbar"
          aria-label={words.fetching(fetched)}
          aria-valuenow={fetched}
          className="h-1.5 overflow-hidden rounded-full bg-track"
        >
          <div className="h-full rounded-full bg-foreground transition-[width] duration-300" style={{ width: `${fetched}%` }} />
        </div>
        <p className="font-medium tabular-nums">{words.fetching(fetched)}</p>
        <p className="text-muted-foreground">{words.goesOn}</p>
      </div>
    );
  }
  const wrong = refused ?? problem;
  const megabytes = words.size(Math.round(size / MEGABYTE));
  return (
    <div className="flex flex-col items-start gap-3 text-small">
      <p className="text-soft-foreground">{borrowed ? words.borrowed(megabytes) : words.text(megabytes)}</p>
      {wrong === undefined ? null : (
        <p role="alert" className="text-danger">
          {wrong}
        </p>
      )}
      <Button variant="primary" disabled={busy} onClick={() => void fetch()}>
        {wrong === undefined ? words.fetch : text.common.retry}
      </Button>
    </div>
  );
}
