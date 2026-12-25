import { expect, it } from "vitest";
import { asksForGrave, isGrave } from "./grave";

it("knows what deletes, publishes, sends or pays, in both languages", () => {
  const grave = [
    ...["Запушь", "закоммить и запушь", "Удали старые ветки", "Снеси это", "Откати", "Отмени изменения", "Верни как было", "Выкатывай"],
    ...["залей на прод", "Опубликуй", "Вмержи", "Влей в main", "Создай PR", "Открой пул реквест", "Отправь", "Оплати"],
    ...["Push it", "commit and push", "Delete the old ones", "roll back", "Revert that", "undo", "Ship it", "Deploy", "open a pr"],
    ...["Open a pull request", "Merge it", "send it", "Publish the release", "drop the table", "rm the folder", "Buy it", "/deploy"],
  ];
  expect(grave.filter((words) => !isGrave(words))).toEqual([]);
});

it("lets everything else be sent at once", () => {
  const harmless = [
    ...["Продолжай", "Дальше", "Закоммить", "Что осталось?", "Покажи, что изменилось", "Проверь себя", "Прогони тесты", "Да, давай"],
    ...["Продумай ещё раз", "Сначала план", "Оставь как было", "Сделай короче", "Проще объясни", "Глянь логи", "Просто сделай"],
    ...["Go on", "Commit", "Run the tests", "What is left?", "Show me the diff", "Why did that fail?", "Scroll to the end", "Prove it"],
    ...["Check the dropdown", "Продублируй блок", "Fix the order", "Look at the process"],
  ];
  expect(harmless.filter(isGrave)).toEqual([]);
});

it("hears a question about it, wherever it stands in the answer", () => {
  for (const asked of ["Удалить старые данные?", "Готово. **Запушить?**", "Push it to main?\n\nThe tests are green.", "Удалить config.json? Он лишний.", "Применить к боевой базе?"]) {
    expect(asksForGrave(asked), asked).toBe(true);
  }
  for (const told of ["Удалил старые данные.", "Запушил. Что дальше?", "Готово.\nПоказать?", "См. https://example.com/push?x=1 и всё.", ""]) {
    expect(asksForGrave(told), told).toBe(false);
  }
});

it("reads an answer to its end, also when a line has a question mark inside of a word", () => {
  for (const told of ["Готово.\nhttp://localhost:5290/?tab=2", "Changed:\n- `size ??= 1`\n- https://example.com/push?x=1 is new", "\n?x"]) {
    expect(asksForGrave(told), told).toBe(false);
  }
  expect(asksForGrave("Смотри:\nhttp://localhost:5290/?tab=2\nУдалить старые данные?")).toBe(true);
});
