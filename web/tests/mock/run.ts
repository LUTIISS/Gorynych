import { setTimeout as pause } from "node:timers/promises";
import { someChronicle } from "./chronicle.ts";
import { type Actor, MockCore } from "./core.ts";
import { fromAbove, someDigest } from "./from-above.ts";
import { fromLibrary } from "./from-library.ts";
import { fromTerminal } from "./from-terminal.ts";
import { speak, word } from "./language.ts";
import { someReplies } from "./replies.ts";
import { withServers } from "./servers.ts";
import { world } from "./world.ts";

// `pnpm mock`: the page with a pretend Mac behind it, to walk around without spending anybody's limits. `pnpm mock en`: in English.
// Every member answers with a few lines, and asks for permission when the message has "команда" in it, or "command".

speak(process.argv[2] === "en" ? "en" : "ru");
const port = Number(process.env.PORT ?? 5290);
const core = new MockCore(world());
const code = "demo-code";
core.codes.add(code);

core.onTurn = (member, text) => void answer(member, text);
fromAbove(core);
fromTerminal(core);
fromLibrary(core);
withServers(core);
core.replies.learned = someReplies();
core.chronicle = someChronicle();
core.above.onMake = (projectId) => {
  setTimeout(() => core.above.written(projectId, someDigest({ at: new Date().toISOString() })), 4000);
};

async function answer(member: Actor, text: string) {
  await pause(700);
  if (text.includes(word("команда", "command"))) {
    member.ask({ tool: "Команда", title: "pnpm add sharp", detail: "pnpm add sharp" });
    while (core.member(member.id).state === "waiting") await pause(200);
  }
  member.tool("Поиск", "byFullness");
  await pause(500);
  member.tool("Чтение", "src/lib/limits.ts");
  const code = "```ts\nconst answer = 42;\n```\n";
  const words = word(
    `Прочитал: «${text}».\n\nЭто ответ понарошку, чтобы посмотреть, как он пишется по кусочкам. В нём есть **список**:\n\n- первое;\n- второе;\n- третье.\n\n${code}`,
    `I have read: “${text}”.\n\nThis answer only pretends, to see how it is written piece by piece. There is a **list** in it:\n\n- the first;\n- the second;\n- the third.\n\n${code}`,
  );
  for (const piece of words.match(/.{1,6}/gsu) ?? []) {
    if (core.member(member.id).state === "idle") return;
    member.write(piece);
    await pause(40);
  }
  member.finish();
}

await core.start(port);
core.codes.add(code);
console.log(`${core.url}/connect#${code}`);
// The code is good for one of them.
console.log(`${core.phoneUrl}/connect#${code}   as a phone sees it from outside`);
