import { useEffect, useState } from "react";
import { languageOf, type Piece } from "./colours";
import ColoursWorker from "./colours.worker.ts?worker";

/** Longer ones are read without colours: a phone would think about them for seconds. */
const LONGEST = 400_000;
const PATIENCE = 4000;

/** The lines of a program in colours, once they are known. Until then, and when they never are, it is read without. */
export function useColours(name: string, text: string): Piece[][] | undefined {
  const [found, setFound] = useState<{ text: string; lines: Piece[][] }>();
  const language = text.length <= LONGEST ? languageOf(name) : undefined;
  useEffect(() => {
    if (!language || !text) return;
    const worker = new ColoursWorker();
    const end = () => worker.terminate();
    const timer = setTimeout(end, PATIENCE);
    worker.onmessage = ({ data }: MessageEvent<Piece[][] | null>) => {
      if (data) setFound({ text, lines: data });
      end();
    };
    worker.postMessage({ text, language });
    return () => {
      clearTimeout(timer);
      end();
    };
  }, [text, language]);
  return found?.text === text ? found.lines : undefined;
}
