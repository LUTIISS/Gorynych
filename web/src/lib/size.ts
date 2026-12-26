import { locale } from "@/lib/language";
import { text } from "@/text";

const digits = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });

/** "340 КБ", "1,2 МБ", "1,4 ГБ". A thousand to a step, as the Finder counts. */
export function sizeText(bytes: number): string {
  const [small, middle, large, largest] = text.files.sizes;
  if (bytes < 1000) return `${bytes} ${small}`;
  // Rounded up it would be a thousand of them.
  if (bytes < 999_500) return `${Math.round(bytes / 1000)} ${middle}`;
  if (bytes < 999_500_000) return `${digits.format(bytes / 1_000_000)} ${large}`;
  return `${digits.format(bytes / 1_000_000_000)} ${largest}`;
}

/** How much memory something holds. It changes from one look to the next, and tenths of a megabyte would only flicker. */
export const memoryText = (bytes: number) =>
  sizeText(bytes < 1_000_000 || bytes >= 999_500_000 ? bytes : Math.round(bytes / 1_000_000) * 1_000_000);

/** What a file is, as its name says: "PDF". */
export function kindText(name: string): string {
  const [, end] = /.\.([\p{L}\p{N}]{1,8})$/u.exec(name) ?? [];
  return end?.toUpperCase() ?? "";
}
