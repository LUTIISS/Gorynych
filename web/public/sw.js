// Works while no page is open: shows what the Mac has to tell, and keeps the page itself for the time when the Mac sleeps.
// The browser runs this file as it lies here, nothing builds it. The other half is in src/news.

/** The page and the files it is built of. Never an answer of the Mac: those are nobody else's business. */
const PAGE = "gorynych-page";
/** Where a touched notice leads, until the page has read it. */
const WISH = "gorynych-wish";
/** After so many milliseconds without an answer the kept page is better than nothing. A good line needs one second. */
const PATIENCE = 2000;
/** A page that has asked for nothing for so long has what it needs. */
const REST = 1000;
/** What an open page has asked for and does not have yet. */
const wanted = new Set();

self.addEventListener("install", (event) => {
  // The page that has brought us here was loaded past us, so it is fetched once more. News work without it, too.
  const kept = fetch("/", { cache: "no-cache" }).then(keep);
  event.waitUntil(kept.catch(() => {}).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  // The browser asks the Mac for a page at once, and does not wait until this file has been started for it.
  const preload = self.registration.navigationPreload?.enable();
  event.waitUntil(Promise.all([preload, self.clients.claim()]));
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const { origin, pathname } = new URL(request.url);
  // The plain page is never kept, least of all in the place of the real one: it says how things are right now.
  const isPlain = pathname === "/state" || pathname.startsWith("/state/");
  if (request.method !== "GET" || origin !== self.location.origin || pathname.startsWith("/api/") || isPlain) return;
  if (request.mode === "navigate") {
    const fresh = Promise.resolve(event.preloadResponse).then((answer) => answer ?? fetch(request));
    // Copied before anybody reads it, and kept also when it comes too late for this time.
    const copy = fresh.then((answer) => answer.clone());
    event.waitUntil(copy.then((answer) => atRest().then(() => keep(answer))).catch(() => {}));
    event.respondWith(page(fresh));
  } else {
    const answer = file(request, pathname);
    const hasCome = () => wanted.delete(answer);
    wanted.add(answer);
    answer.then(hasCome, hasCome);
    event.respondWith(answer);
  }
});

/** The Mac comes first, so that a new version is there at the next opening. */
async function page(fresh) {
  const late = new Promise((resolve) => setTimeout(resolve, PATIENCE));
  const answer = await Promise.race([fresh.catch(() => undefined), late]);
  // Whoever is not let in (whose.rs) is told why, and the kept page would only say that it cannot reach the Mac.
  if (answer?.ok || answer?.status === 403) return answer;
  return (await caches.match("/", { cacheName: PAGE })) ?? answer ?? fresh;
}

/**
 * After an update nothing of the page is here. If all of it came at once, the first script would be the last one there, and over a slow line that is
 * seconds. So the page that is opening goes first, and most of the rest comes with it (`file`).
 */
async function atRest() {
  do {
    await Promise.allSettled(wanted);
    await new Promise((resolve) => setTimeout(resolve, REST));
  } while (wanted.size > 0);
}

/** Everything the page needs before the page itself, so that what is kept is never half of a version. */
async function keep(answer) {
  if (!answer.ok) return;
  const html = await answer.clone().text();
  const cache = await caches.open(PAGE);
  const files = [...html.matchAll(/(?:src|href)="(\/[^"]+\.\w+)"/g)].map(([, name]) => name);
  const have = await Promise.all(files.map((name) => cache.match(name)));
  await cache.addAll(files.filter((_, place) => !have[place]));
  await cache.put("/", answer);
  for (const { url } of await cache.keys()) {
    const { pathname } = new URL(url);
    if (/^\/assets\/.+\.(js|css)$/.test(pathname) && !files.includes(pathname)) await cache.delete(url);
  }
}

/** On a full phone there is no room for a copy, and what it was made of is wanted all the same. */
const lay = (name, request, answer) => caches.open(name).then((cache) => cache.put(request, answer)).catch(() => {});

async function file(request, pathname) {
  const kept = await caches.match(request, { cacheName: PAGE });
  // The name of a built file changes with what is in it.
  if (kept && pathname.startsWith("/assets/")) return kept;
  try {
    const answer = await fetch(request);
    if (answer.status === 200) await lay(PAGE, request, answer.clone());
    return answer;
  } catch (error) {
    if (kept) return kept;
    throw error;
  }
}

self.addEventListener("push", (event) => {
  // From 18.4 on iOS reads the message by itself and shows it when we do not, and a touch on it leads to the right place
  // without us, which is surer (WebKit bug 268797).
  if (event.notification) return;
  const { notification, app_badge: chats } = read(event.data);
  event.waitUntil(Promise.all([show(notification ?? {}), count(chats)]));
});

function read(data) {
  try {
    return data.json();
  } catch {
    return {};
  }
}

/** What is said when nothing could be read. */
const WORDS = {
  ru: { title: "Горыныч", body: "Есть новое" },
  en: { title: "Gorynych", body: "Something is new" },
};

/** The Mac has written its language into the page. Until one is kept here, it is the language of the device. */
async function spoken() {
  const page = await caches.match("/", { cacheName: PAGE }).catch(() => undefined);
  const [, written] = /<html[^>]*\slang="(\w+)"/.exec(page ? await page.text() : "") ?? [];
  const lang = written ?? self.navigator.language?.slice(0, 2);
  return lang in WORDS ? lang : "en";
}

/** Whatever has come, something is shown: iOS takes the permission away from a page that is woken up and says nothing. */
async function show({ title, body, tag, data, lang, silent = false }) {
  const own = lang ?? (await spoken());
  const words = WORDS[own] ?? WORDS.en;
  return self.registration.showNotification(title ?? words.title, {
    body: body ?? words.body,
    tag,
    // The next one about the same is news again, unless it only says more. Without a name it is an error to ask for that.
    renotify: Boolean(tag) && !silent,
    silent,
    icon: "/icons/icon-192.png",
    lang: own,
    data,
  });
}

/** The number on the icon: how many chats have something for the person. */
async function count(chats) {
  if (chats) await self.navigator.setAppBadge?.(chats).catch(() => {});
}

self.addEventListener("notificationclick", (event) => {
  // Words about the door belong to no chat and have a page of their own.
  const { chat, page } = event.notification.data ?? {};
  event.notification.close();
  event.waitUntil(open(chat ? `/chat/${encodeURIComponent(chat)}` : page?.startsWith("/") ? page : "/"));
});

async function open(path) {
  // Written down before anything else. iOS may bring the app to the front without a word to the page, or begin it at its
  // first page (WebKit bugs 263687 and 268797), so the page looks here whenever it comes to the front.
  const wish = new Response(JSON.stringify({ path, at: Date.now() }));
  await lay(WISH, "/wish", wish);
  const pages = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  // Not a window with a single chat: nothing leads from there to another one.
  const whole = pages.filter(({ url }) => !new URL(url).pathname.startsWith("/w/"));
  const page = whole.find(({ visibilityState }) => visibilityState === "visible") ?? whole[0];
  if (!page) return self.clients.openWindow(path);
  page.postMessage("wish");
  await page.focus();
}
