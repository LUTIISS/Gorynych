/**
 * What deletes, publishes, sends or pays. One press must not be enough for it, whoever has proposed it: such a reply only
 * goes into the field, and the person sends it from there. It goes by words, so it is careful rather than exact: whoever
 * wants to say "Покажи релиз" presses once more.
 */
const BEGINS = [
  ...["удал", "снес", "сотр", "стер", "стир", "очист", "выброс", "выкин", "сброс", "откат", "отмен", "верни", "вернут", "грохн", "дропн"],
  ...["пуш", "запуш", "допуш", "выкат", "раскат", "залей", "залит", "залив", "вылож", "выклад", "публик", "опублик", "релиз", "зарелиз"],
  ...["выпус", "деплой", "задепло", "продакш", "мерж", "смерж", "вмерж", "мердж", "смердж", "вмердж", "влей", "влив"],
  ...["отправ", "пошли", "разошл", "рассыл", "пулреквест", "оплат", "заплат", "купи", "закаж", "потрат", "форс", "перезапис", "боев"],
  ...["delet", "remov", "eras", "wipe", "wiping", "revert", "rollback", "discard", "purg", "destroy", "uninstall", "overwrit", "truncat", "cancel"],
  ...["push", "deploy", "releas", "publish", "merg", "upload", "submit", "email", "purchas", "spend", "charg", "force"],
];
/** Longer words that begin like this are something else: "продолжай", "dropdown", "shipping". */
const WHOLE = [
  ...["прод", "прода", "проде", "слить", "слей", "кати", "пр"],
  ...["prod", "production", "drop", "reset", "undo", "ship", "send", "sends", "post", "pay", "buy", "rm", "pr"],
];
const PHRASES = ["pull request", "пул реквест", "roll back", "go live"];

const wordsOf = (text: string) => text.toLowerCase().replaceAll("ё", "е").match(/[\p{L}\p{N}]+/gu) ?? [];

export function isGrave(words: string): boolean {
  const all = wordsOf(words);
  return (
    all.some((word) => WHOLE.includes(word) || BEGINS.some((begin) => word.startsWith(begin))) ||
    PHRASES.some((phrase) => ` ${all.join(" ")} `.includes(` ${phrase} `))
  );
}

/** Whatever is said to "Удалить старые данные?" may be taken for a yes, also "Продолжай". */
export function asksForGrave(answer: string): boolean {
  // Every other part is a sentence. Between two of them stand the marks that end it, or nothing at all where a line ends.
  const parts: (string | undefined)[] = answer.split(/([.!?…]+)(?=[\s*_"»”)]|$)|\n/);
  return parts.some((part = "", place) => place % 2 === 0 && parts[place + 1]?.includes("?") && isGrave(part));
}
