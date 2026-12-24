// Whether a window can be taken hold of at this place of its page: in one of its heads, or in the strip beside the three buttons
// of macOS, wherever nothing can be pressed, typed or marked. In pixels of the page.
((x, y) => {
  const at = document.elementFromPoint(x, y);
  const pressed =
    "a, button, input, textarea, select, label, summary, video, audio, iframe, [contenteditable], [draggable=true], " +
    "[role=button], [role=link], [role=tab], [role=option], [role=menuitem], [role=checkbox], [role=radio], [role=switch], " +
    "[role=combobox], [role=slider], [role=separator], [role=dialog]";
  if (!at || at.closest(pressed)) return false;
  return y < 28 || at.closest("[data-head]") !== null;
})
