import { describe, expect, it } from "vitest";
import { groups } from "@/settings/map";
import { allWords } from "@/text/both";
import { findSettings, idOf, places } from "./find";

const first = (words: string) => {
  const [best] = findSettings(words);
  return best && idOf(best);
};

describe("the search in the settings", () => {
  it("finds by the name, in both languages whichever is spoken", () => {
    expect(["Тема", "theme", "Роли", "roles", "размер текста", "Wardrobe"].map(first)).toEqual([
      "look/theme",
      "look/theme",
      "roles",
      "roles",
      "look/text",
      "wardrobe",
    ]);
  });

  it("finds by what people call it, and by what they complain about", () => {
    const said = {
      "уведомления не приходят": "notices/phone",
      "нет звука": "notices/sounds",
      "beep": "notices/sounds",
      "громкость": "notices/sounds",
      push: "notices/phone",
      sound: "notices/sounds",
      "mute": "notices/sounds",
      "шрифт": "look/text",
      dark: "look/theme",
      "тёмная тема": "look/theme",
      "темная": "look/theme",
      "микрофон не работает": "voice/microphone",
      "как поменять язык": "look/language",
      "бэкап": "copies",
      "хоткеи": "keys",
      "автозапуск": "app/login",
      "mac засыпает": "devices/awake",
      "запретить пуш в main": "bounds",
      "подключить айфон": "devices",
      "чаты с другого mac": "devices/macs",
      "mac mini": "devices/macs",
      "second mac": "devices/macs",
      "экспорт": "copies/files",
      "как выйти из аккаунта": "accounts",
      "настройка шрифта": "look/text",
      logout: "accounts",
      "too small": "look/text",
      "the Mac falls asleep": "devices/awake",
      "перенести на новый mac": "profile",
      "тормозит": "state",
      "зависло": "state",
      "место на диске": "state/disk",
      "процессор": "state/programs",
      "сломалось": "state/failures",
      "отчёт": "state/report",
      slow: "state",
      frozen: "state",
      "экспорт настроек": "profile",
      "откатить правки агента": "chats/files",
      "the agent broke my code": "chats/files",
      checkpoint: "chats/files",
      "питомец поверх окон": "wardrobe/desktop",
      "мешает на созвоне": "wardrobe/desktop",
      "pet on the desktop": "wardrobe/desktop",
      "экран": "look",
      "запись": "voice/microphone",
      recording: "voice/microphone",
    };
    expect(Object.fromEntries(Object.keys(said).map((words) => [words, first(words)]))).toEqual(said);
  });

  it("does not mind the end of a word, a large letter or ё", () => {
    expect(["уведомлений", "УВЕДОМЛЕНИЯ", "тёмную тему", "ролей"].map(first)).toEqual(["notices", "notices", "look/theme", "roles"]);
  });

  it("asks for all the words, and is content with the nearest where nothing but a setting can be meant", () => {
    expect(findSettings("тема самолёт")).toEqual([]);
    expect(findSettings("тема самолёт", { nearly: true }).map(idOf)[0]).toBe("look/theme");
    for (const nothing of ["  ", "абракадабра", "?!"]) expect(findSettings(nothing, { nearly: true })).toEqual([]);
  });

  it("takes the beginning of a word and never the middle of one", () => {
    expect(findSettings("уведом").map(idOf)[0]).toBe("notices");
    // "экспорт", and "который" of all words.
    expect(findSettings("порт")).toEqual([]);
    expect(first("кот")).toBe("wardrobe/companions");
    expect(findSettings("скилл").map(idOf)).not.toContain("wardrobe");
  });

  it("takes whatever is typed", () => {
    for (const odd of ["wi-fi", "c++", "(", "a.b[", "\\", "qr-код", "can't", "«звук»"]) expect(() => findSettings(odd, { nearly: true })).not.toThrow();
    expect(first("«звук»")).toBe("notices/sounds");
  });

  it("leaves out what is not on this device", () => {
    expect(findSettings("клавиши", { isThere: ({ section }) => section !== "keys" }).map(idOf)).not.toContain("keys");
  });

  it("knows every page, and has no words for what is not there", () => {
    const all = places.map(idOf);
    expect(new Set(all).size).toBe(all.length);
    for (const { text } of Object.values(allWords)) {
      expect(Object.keys(text.setup.find).filter((id) => !all.includes(id))).toEqual([]);
    }
    for (const { sections } of groups) for (const section of sections) expect(all).toContain(section);
  });
});
