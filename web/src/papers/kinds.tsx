import {
  AppWindow,
  AudioLines,
  File,
  FileArchive,
  FileCode2,
  FileText,
  Film,
  Folder,
  Image,
  type LucideIcon,
  Presentation,
  Table2,
  TextAlignStart,
} from "lucide-react";
import type { PaperKind } from "@/api/types";

const icons: Record<PaperKind, LucideIcon> = {
  pdf: FileText,
  picture: Image,
  markdown: TextAlignStart,
  code: FileCode2,
  text: TextAlignStart,
  table: Table2,
  document: FileText,
  slides: Presentation,
  sound: AudioLines,
  film: Film,
  page: AppWindow,
  archive: FileArchive,
  folder: Folder,
  other: File,
};

export function KindIcon({ kind, className }: { kind: PaperKind; className?: string }) {
  const Icon = icons[kind];
  return <Icon aria-hidden="true" className={className} />;
}
