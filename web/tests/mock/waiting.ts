import type { Account, Attachment } from "../../src/api/types.ts";
import type { MockCore } from "./core.ts";
import { word } from "./language.ts";
import { chat, earlier } from "./world.ts";

const picture = (name: string): Attachment => ({ id: name, name, size: 240_000, picture: { width: 1290, height: 800 } });

/** A chat of its own in which two are at work, and four messages wait: a short one, one that is long, one by the clock, a command. */
export function queue(core: MockCore) {
  const [claude, , codex] = core.state.accounts as [Account, Account, Account];
  const one = chat("queue", word("Экран оплаты", "The payment screen"), [claude, codex], { updatedAt: earlier(20_000) });
  core.state.chats.push(one);
  const everybody = one.members.map(({ id }) => id);
  core.sayTo(
    one.id,
    word("Соберите экран оплаты: Claude форму, Codex проверку карты.", "Build the payment screen: Claude the form, Codex the card check."),
    everybody,
  );
  const wait = (text: string, to = everybody, more: { files?: Attachment[]; repeated?: true } = {}) =>
    void core.line.put(one, { text, to, ...more });
  wait(word("Поправь ещё заголовок на телефоне, он режется на 360", "Fix the title on a phone too, it is cut off at 360"), everybody.slice(0, 1));
  wait(
    word(
      "И проверьте, что в тёмной теме читается подпись под полем карты. Там, кажется, слишком бледный серый, и на солнце его совсем не видно",
      "And check that the note under the card field can be read in the dark theme. I think the gray is too pale there, and in the sun one cannot see it at all",
    ),
    everybody,
    { files: [picture(word("экран.png", "screen.png")), picture(word("сетка.png", "grid.png"))] },
  );
  wait(word("Прогони тесты и скажи, что упало", "Run the tests and tell me what failed"), everybody.slice(1), { repeated: true });
  wait("/compact", everybody.slice(0, 1));
}

/** Claude has ended with this, and the line stands still. The other one is through as well. */
export function breakOff(core: MockCore, back?: number) {
  core.actor("queue", 1).finish();
  core.actor("queue", 0).say(word("Форма готова, осталась проверка срока карты.", "The form is done, the expiry check is left."));
  core.actor("queue", 0).finish("failed", back ? word("Лимит закончился", "The limit is used up") : word("Связь прервалась", "The connection was lost"));
  if (back) core.line.setBack("queue", new Date(Date.now() + back).toISOString());
}
