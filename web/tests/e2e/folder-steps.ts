import type { Page } from "@playwright/test";
import { word } from "../mock/language.ts";

export const folderDialog = (page: Page) => page.getByRole("dialog", { name: word("Выбери папку", "Choose a folder") });

/** The button that takes the chosen folder. It is named by what is going to happen. */
export const takeButton = (page: Page) => folderDialog(page).getByRole("button", {
    name: word(/^(Добавить «|Новый чат в «|Добавить$)/, /^(Add “|New chat in “|Add$)/),
  });

/** Goes into a folder: in the columns on a wide screen, in the list on a phone. */
export const openFolder = (page: Page, name: string) =>
  folderDialog(page)
    // What is known about a folder is said after its name.
    .getByRole("option", { name: new RegExp(`^${name}( git)?( ${word("Уже в списке", "Already on the list")})?$`) })
    .or(folderDialog(page).getByRole("button", { name: new RegExp(`^${word("Открыть папку", "Open the folder")} ${name}(, git)?$`) }))
    .click();

export const pathField = (page: Page) => folderDialog(page).getByRole("textbox", { name: word("Путь к папке", "Path to the folder") });
/** On a wide screen it leads a list with the arrows, on a phone it is only a field. */
export const findField = (page: Page) =>
  folderDialog(page).getByRole("combobox", { name: word("Найти папку", "Find a folder") }).or(folderDialog(page).getByRole("searchbox", { name: word("Найти папку", "Find a folder") }));
