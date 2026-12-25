import { navigate } from "wouter/use-browser-location";
import { createStore } from "@/state/store";

/** A file that was chosen or let go over the window, for the dialog that takes it apart. */
export const brought = createStore<File | null>(null);

export const isProfile = ({ name }: { name: string }) => name.toLowerCase().endsWith(".gorynych");

/** Wherever somebody is: the page under the dialog stays. */
export function openProfile(file: File) {
  brought.set(file);
  const { pathname, search } = window.location;
  const next = new URLSearchParams(search);
  if (next.get("open") === "profile") return;
  next.set("open", "profile");
  next.delete("for");
  navigate(`${pathname}?${next}`, { state: { overlay: true } });
}
