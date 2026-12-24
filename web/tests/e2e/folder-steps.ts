import type { Page } from "@playwright/test";

export const folderDialog = (page: Page) => page.getByRole("dialog", { name: "Выбери папку" });

/** The button that takes the chosen folder. It is named by what is going to happen. */
export const takeButton = (page: Page) => folderDialog(page).getByRole("button", { name: /^(Добавить «|Новый чат в «|Добавить$)/ });

/** Goes into a folder: in the columns on a wide screen, in the list on a phone. */
export const openFolder = (page: Page, name: string) =>
  folderDialog(page)
    // What is known about a folder is said after its name.
    .getByRole("option", { name: new RegExp(`^${name}( git)?( Уже в списке)?$`) })
    .or(folderDialog(page).getByRole("button", { name: new RegExp(`^Открыть папку ${name}(, git)?$`) }))
    .click();

export const pathField = (page: Page) => folderDialog(page).getByRole("textbox", { name: "Путь к папке" });
/** On a wide screen it leads a list with the arrows, on a phone it is only a field. */
export const findField = (page: Page) =>
  folderDialog(page).getByRole("combobox", { name: "Найти папку" }).or(folderDialog(page).getByRole("searchbox", { name: "Найти папку" }));
