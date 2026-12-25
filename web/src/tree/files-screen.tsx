import { ScreenHeader } from "@/shell/screen";
import { text } from "@/text";
import { TreeFace } from "./tree-face";

/** The files of a project over the whole screen: on a phone there is no sidebar that could have a second face. */
export function FilesScreen() {
  return (
    <>
      <ScreenHeader title={text.tree.files} back="/" />
      <div className="flex min-h-0 flex-1 flex-col bg-sidebar pt-2">
        <TreeFace />
      </div>
    </>
  );
}
