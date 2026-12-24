// Runs in the page that macOS has made of a file of Office, and says where its pages are. FONTS and TALL come from main.rs.
const style = document.createElement("style");
style.textContent = FONTS;
document.head.append(style);
await Promise.all([...document.fonts].map((font) => font.load().catch(() => {})));
await document.fonts.ready;

const boxOf = (one) => {
  const { left, top, right, bottom } = one.getBoundingClientRect();
  return { left: left + scrollX, top: top + scrollY, right: right + scrollX, bottom: bottom + scrollY };
};

const slides = [...document.querySelectorAll("div.slide")].map(boxOf);
if (slides.length > 0) {
  return JSON.stringify(
    slides.map(({ left, top, right, bottom }) => ({ x: left, y: top, width: right - left, height: bottom - top, down: 0, tall: bottom - top })),
  );
}

// A document comes as one long strip for each of its sections, with the edges of the paper around it. It is cut into pages here, and
// never through a line, a picture or a row of a table.
const pages = [];
for (const section of document.body.children) {
  if (section.tagName !== "DIV") continue;
  const look = getComputedStyle(section);
  const { left, top, right, bottom } = boxOf(section);
  const [above, below] = [parseFloat(look.paddingTop) || 0, parseFloat(look.paddingBottom) || 0];
  const room = Math.max(100, TALL - above - below);

  // Where the document says itself that a new page begins stands a sign of its own.
  const breaks = [];
  const texts = document.createTreeWalker(section, NodeFilter.SHOW_TEXT);
  const found = [];
  while (texts.nextNode()) found.push(texts.currentNode);
  for (const text of found) {
    for (let at = text.data.indexOf("\f"); at !== -1; at = text.data.indexOf("\f")) {
      text.deleteData(at, 1);
      const mark = document.createElement("span");
      text.splitText(at).before(mark);
      breaks.push(mark);
    }
  }

  const whole = [];
  const lines = document.createTreeWalker(section, NodeFilter.SHOW_TEXT);
  while (lines.nextNode()) {
    if (lines.currentNode.data.trim() === "") continue;
    const range = document.createRange();
    range.selectNodeContents(lines.currentNode);
    for (const line of range.getClientRects()) whole.push([line.top + scrollY, line.bottom + scrollY]);
  }
  for (const one of section.querySelectorAll("img, svg, tr")) {
    const box = boxOf(one);
    if (box.bottom - box.top <= room) whole.push([box.top, box.bottom]);
  }
  whole.sort(([a], [b]) => a - b);
  const forced = breaks.map((mark) => {
    // What stands behind the mark begins the next page, and the mark itself is at the end of a line.
    const next = document.createRange();
    next.setStartAfter(mark);
    next.setEndAfter(section.lastChild);
    const [first] = next.getClientRects();
    return first ? first.top + scrollY : bottom;
  });

  const end = whole.reduce((most, [, down]) => Math.max(most, down), top + above + 1);
  let from = top + above;
  while (from < end - 1 && pages.length < 2000) {
    let to = Math.min(end, from + room);
    const ends = forced.find((at) => at > from + 1 && at <= to + 1);
    if (ends !== undefined) to = ends;
    else if (to < end) {
      for (;;) {
        const cut = whole.find(([up, down]) => up < to - 0.5 && down > to + 0.5 && up > from + 1);
        if (!cut) break;
        to = cut[0];
      }
    }
    pages.push({ x: left, y: from, width: right - left, height: to - from, down: above, tall: TALL });
    from = to;
  }
}
return JSON.stringify(pages);
