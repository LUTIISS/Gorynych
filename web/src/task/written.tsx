import { createContext, memo, use, useMemo, useState } from "react";
import ReactMarkdown, { type Components, type Options } from "react-markdown";
import remarkGfm from "remark-gfm";
import { taskPicture } from "@/api/calls";
import { legible } from "@/lib/legible";
import { asWritten, components, Link } from "@/thread/markdown";
import { text } from "@/text";
import { githubWords } from "./github-words";
import { useOpenTask } from "./open";
import { isReadHere } from "./place";

/** The address of the repository that the words are from. */
const Repository = createContext("");
const InLink = createContext(false);

/** Where GitHub keeps what people have put into their texts. */
const PICTURE = /^https:\/\/[\w.-]+\/(?:user-attachments\/assets\/[\w-]+|[\w.-]+\/[\w.-]+\/assets\/\d+\/[\w-]+)$/;

/** Another task of the same GitHub is read here as well. */
const TaskOrWeb: Components["a"] = ({ href, children }) => {
  const openTask = useOpenTask();
  const isHere = isReadHere(href, use(Repository));
  return <InLink value={true}>{isHere ? <a {...openTask(href)}>{children}</a> : <Link href={href}>{children}</Link>}</InLink>;
};

/** Of a private repository a picture is given only to whoever is signed in there, and that is the Mac. Any other stays a link. */
const Picture: Components["img"] = ({ src, alt = "" }) => {
  const [isLost, setLost] = useState(false);
  const isInLink = use(InLink);
  if (typeof src !== "string" || isLost || !PICTURE.test(src)) {
    const words = text.chat.image(alt);
    return isInLink ? <span>{words}</span> : <Link href={typeof src === "string" ? src : undefined}>{words}</Link>;
  }
  const picture = (
    <img
      src={taskPicture(src)}
      alt={alt}
      loading="lazy"
      onError={() => setLost(true)}
      className="my-2 max-h-96 max-w-full rounded-lg border object-contain"
    />
  );
  return isInLink ? picture : <Link href={src}>{picture}</Link>;
};

const own: Components = { ...components, a: TaskOrWeb, img: Picture };

/** What somebody has written on GitHub. `repository` is its address on the web. */
export const Written = memo(function Written({ source, repository }: { source: string; repository: string }) {
  const plugins = useMemo<Options["remarkPlugins"]>(() => [remarkGfm, [githubWords, { repository }]], [repository]);
  return (
    <Repository value={repository}>
      <div className="prose wrap-anywhere">
        <ReactMarkdown remarkPlugins={plugins} urlTransform={asWritten} components={own}>
          {legible(source)}
        </ReactMarkdown>
      </div>
    </Repository>
  );
});
