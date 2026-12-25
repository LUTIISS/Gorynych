import { Dialog as Radix } from "radix-ui";
import { FolderBrowser } from "@/folders/browser";

interface FoldersDialogProps {
  open: boolean;
  /** The project that gets a folder with context, `ALL` of them, or the copies. */
  contextOf?: string;
  onClose(): void;
}

/** Walks through the folders of the Mac and adds one of them as a project or to the context of one, or copies go there. */
export function FoldersDialog({ open, contextOf, onClose }: FoldersDialogProps) {
  return (
    <Radix.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Radix.Portal>
        <Radix.Overlay className="fixed inset-x-0 top-app-top flex h-app items-end justify-center bg-veil pt-10 data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in md:items-center md:p-6">
          <FolderBrowser contextOf={contextOf} onClose={onClose} />
        </Radix.Overlay>
      </Radix.Portal>
    </Radix.Root>
  );
}
