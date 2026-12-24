/** `navigator.clipboard` exists only over https and on localhost, and the page is often opened by a local address. */
export async function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Permission refused or the page lost focus: the old way below may still work.
    }
  }
  return copyWithSelection(text);
}

/**
 * For words that have to be asked for first. Safari lets a press write to the clipboard, and by the time the answer has
 * come the press is over. So the clipboard is given the promise at once. Rejects when the words do not come.
 */
export async function copyWhenKnown(words: Promise<string>): Promise<boolean> {
  if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
    const inside = words.then((text) => new Blob([text], { type: "text/plain" }));
    // Whoever has asked for the words hears of it below.
    inside.catch(() => {});
    try {
      await navigator.clipboard.write([new ClipboardItem({ "text/plain": inside })]);
      return true;
    } catch {
      // Refused, or this browser wants the words themselves.
    }
  }
  return copyText(await words);
}

function copyWithSelection(text: string): boolean {
  const focused = document.activeElement;
  const field = document.createElement("textarea");
  field.value = text;
  field.readOnly = true;
  field.className = "fixed top-0 left-0 opacity-0 text-field";
  // Inside an open dialog: its focus trap would pull the focus out of a field placed in the body.
  const host = focused?.closest('[role="dialog"]') ?? document.body;
  host.append(field);
  field.select();
  field.setSelectionRange(0, text.length);
  let copied = false;
  try {
    copied = document.execCommand("copy");
  } catch {
    copied = false;
  }
  field.remove();
  if (focused instanceof HTMLElement) focused.focus({ preventScroll: true });
  return copied;
}
