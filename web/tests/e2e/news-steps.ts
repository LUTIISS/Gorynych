import type { Page } from "@playwright/test";

/** What this browser has done with news. Nothing of it is real: no notice is shown on this Mac, and no service is asked. */
export interface News {
  permission: NotificationPermission;
  /** What the person will say when the system asks. */
  says: NotificationPermission;
  /** Whether each question of the system has come right from a touch. */
  asked: boolean[];
  subscribed: boolean;
  /** How many subscriptions there have been. Each has an address of its own. */
  made: number;
  /** Those that lie on the locked screen, by chat. */
  notices: string[];
  /** The number on the icon. */
  badge?: number;
}

const start: News = { permission: "default", says: "granted", asked: [], subscribed: false, made: 0, notices: [] };

/**
 * Gives the page what an iPhone gives to a page on its Home Screen. It lies in the storage of the browser, because it has
 * to outlive the page as the real thing does.
 */
export async function pretendNews(page: Page, given: Partial<News> = {}) {
  await page.addInitScript(
    (given: News) => {
      const read = (): News => JSON.parse(sessionStorage.getItem("news") ?? JSON.stringify(given));
      const write = (change: Partial<News>) => sessionStorage.setItem("news", JSON.stringify({ ...read(), ...change }));
      write({});

      const subscription = {
        options: { applicationServerKey: null },
        toJSON: () => ({
          endpoint: `https://web.push.apple.com/abc${read().made > 1 ? read().made : ""}`,
          expirationTime: null,
          keys: { p256dh: "BC", auth: "BT" },
        }),
        unsubscribe: async () => {
          write({ subscribed: false });
          return true;
        },
      };
      const pushManager = {
        getSubscription: async () => (read().subscribed ? subscription : null),
        async subscribe() {
          if (read().permission !== "granted") throw new DOMException("", "NotAllowedError");
          if (!read().subscribed) write({ subscribed: true, made: read().made + 1 });
          return subscription;
        },
      };
      const give = (to: object, name: string, value: PropertyDescriptor) =>
        Object.defineProperty(to, name, { configurable: true, ...value });
      give(window, "PushManager", { value: class {} });
      give(window, "Notification", {
        value: class {
          static get permission() {
            return read().permission;
          }
          static async requestPermission() {
            const { asked, says } = read();
            write({ asked: [...asked, navigator.userActivation.isActive], permission: says });
            return says;
          }
        },
      });
      give(ServiceWorkerRegistration.prototype, "pushManager", { get: () => pushManager });
      give(ServiceWorkerRegistration.prototype, "showNotification", {
        value: () => Promise.reject(new Error("never on this Mac")),
      });
      give(ServiceWorkerRegistration.prototype, "getNotifications", {
        value: async () =>
          read().notices.map((chat) => ({
            data: { chat },
            close: () => write({ notices: read().notices.filter((other) => other !== chat) }),
          })),
      });
      give(Navigator.prototype, "setAppBadge", { value: async (badge: number) => write({ badge }) });
      give(Navigator.prototype, "clearAppBadge", { value: async () => write({ badge: 0 }) });
    },
    { ...start, ...given },
  );
}

/** The person has changed something in the settings of the system. */
export const setNews = (page: Page, change: Partial<News>) =>
  page.evaluate((change) => {
    sessionStorage.setItem("news", JSON.stringify({ ...JSON.parse(sessionStorage.getItem("news")!), ...change }));
  }, change);

export const news = (page: Page) => page.evaluate((): News => JSON.parse(sessionStorage.getItem("news")!));
