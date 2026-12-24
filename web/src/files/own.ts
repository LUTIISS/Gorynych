import { fileAddress } from "@/api/calls";
import type { Attachment } from "@/api/types";

/** By the id on the Mac. */
const held = new Map<string, string>();

/** Older ones are loaded from the Mac again, if anybody goes back to them. */
const MOST = 40;

/**
 * This very page has sent the picture. It is shown at once, and a phone need not load it back. It is opened before anybody
 * asks for it, or the chat would blink when it takes the place of the small one.
 */
export async function holdPicture(id: string, picture: Blob) {
  const image = new Image();
  image.src = URL.createObjectURL(picture);
  await image.decode().catch(() => {});
  held.set(id, image.src);
  if (held.size <= MOST) return;
  const [oldest, address] = held.entries().next().value!;
  held.delete(oldest);
  URL.revokeObjectURL(address);
}

/** The picture as it is shown in a chat. */
export const pictureAddress = ({ id }: Attachment) => held.get(id) ?? fileAddress(id, true);

export const isHere = ({ id }: Attachment) => held.has(id);
