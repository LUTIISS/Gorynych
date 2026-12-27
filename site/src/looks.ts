/** Themes that can be worn here, by the names they have in the app. The first one is what the page comes in. */
export const looks = ["graphite", "newyear", "stove", "lake", "village", "birch"] as const;
export type Look = (typeof looks)[number];

/** Everybody in the wardrobe, in its order and by the names they have in the app. */
export const heroes = [
  "gorynych", "ilya", "svyatoslav", "hut", "frog", "cat", "wolf", "bear", "bun", "fish", "emelya", "sack", "koschei", "yaga", "firebird", "frost", "maiden",
] as const;
export type Hero = (typeof heroes)[number];

/** Who comes along with each theme. */
export const companions: Record<Look, Hero> = {
  graphite: "gorynych",
  newyear: "maiden",
  stove: "bun",
  lake: "fish",
  village: "hut",
  birch: "bear",
};

/** How things can be in the chat. */
export const moods = ["works", "needed", "done", "spent", "sleeps"] as const;
export type Mood = (typeof moods)[number];

/** What is new, in the order of the page. */
export const news = ["mind", "history", "vpn", "task", "desk"] as const;
export type News = (typeof news)[number];

/** What there is to see on the desktop around the companion, by the names of the signs of the app. */
export const signs = [
  "Folder", "Globe", "Mail", "CalendarDays", "Image", "Music", "PenTool", "SquareTerminal", "Trash2",
  "Search", "Wifi", "BatteryFull", "Layers", "Frame", "Square", "Type", "Circle", "X", "ShieldCheck", "ShieldOff",
] as const;
export type Sign = (typeof signs)[number];

/** The sounds of the app, by the names of their files, in the order of the settings there. */
export const sounds = ["strum", "bell", "pot"] as const;

/** Gingerbreads that lie on the page, the ones with the best jokes first. On a phone there is no room for the last one. */
export const deeds = ["fish", "head", "check", "turnip", "thirty", "bun"] as const;
export type Deed = (typeof deeds)[number];

/** What the window wears when somebody comes to it. The page itself changes only when they press something. */
export const FIRST: Look = "newyear";
