// The plain page (plain.rs). Every button asks the Mac for one thing and says what has come of it.
const said = document.querySelector("#said");
const field = document.querySelector("textarea");

async function ask(path, body) {
  const answer = await fetch(path, {
    method: "POST",
    headers: { "x-gorynych": "1", "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (answer.ok) return;
  const { problem } = await answer.json().catch(() => ({}));
  throw new Error(problem ?? `HTTP ${answer.status}`);
}

document.addEventListener("click", async ({ target }) => {
  const button = target.closest("button[data-ask], button[data-copy]");
  if (!button) return;
  const { ask: path, body = "{}", copy, done } = button.dataset;
  button.disabled = true;
  try {
    if (copy) await navigator.clipboard.writeText(document.querySelector(copy).textContent);
    else await ask(path, JSON.parse(body));
    if (done) said.textContent = done;
    else location.reload();
  } catch (problem) {
    said.textContent = problem.message;
  }
  button.disabled = false;
});

document.querySelector("form")?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const { path, to } = event.target.dataset;
  // Under the same name twice it is said once.
  event.target.dataset.key ||= [...crypto.getRandomValues(new Uint8Array(16))].map((byte) => byte.toString(16)).join("");
  try {
    await ask(path, { text: field.value, to: JSON.parse(to), key: event.target.dataset.key });
    field.value = "";
    // Somebody has to have begun with it by then, or the page would not know that it goes on.
    setTimeout(() => location.reload(), 700);
  } catch (problem) {
    said.textContent = problem.message;
  }
});

if (field) scrollTo(0, document.body.scrollHeight);
// Somebody is at work. What is new comes with the whole page, as long as nothing is being typed or read further up.
if (document.body.dataset.goesOn !== undefined) {
  setInterval(() => {
    const isAtEnd = innerHeight + scrollY > document.body.scrollHeight - 200;
    if (!field?.value && isAtEnd && !document.hidden) location.reload();
  }, 4000);
}
