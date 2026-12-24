interface Options {
  onShare?(share: number): void;
  signal?: AbortSignal;
}

/** Nothing has moved for so long: the network is gone, though nobody has said so. The last piece counts as gone early. */
const STALLED = 60_000;

/** Takes a file to the Mac and tells how far it has come, which `fetch` does not. Rejects when it does not get there. */
export function carry(path: string, file: Blob, { onShare, signal }: Options): Promise<{ status: number; words: string }> {
  return new Promise((resolve, reject) => {
    const lost = () => reject(new Error("the file has not arrived"));
    if (signal?.aborted) return lost();
    const request = new XMLHttpRequest();
    let patience: ReturnType<typeof setTimeout> | undefined;
    const moves = () => {
      clearTimeout(patience);
      patience = setTimeout(() => request.abort(), STALLED);
    };
    const callOff = () => request.abort();
    request.onloadend = () => {
      clearTimeout(patience);
      signal?.removeEventListener("abort", callOff);
    };
    request.onload = () => resolve({ status: request.status, words: request.responseText });
    request.onerror = lost;
    request.onabort = lost;
    request.upload.onprogress = ({ loaded, total }) => {
      moves();
      onShare?.(total > 0 ? loaded / total : 0);
    };
    signal?.addEventListener("abort", callOff);

    request.open("POST", path);
    request.setRequestHeader("Content-Type", "application/octet-stream");
    request.setRequestHeader("X-Gorynych", "1");
    request.send(file);
    moves();
  });
}
