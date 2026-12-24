/** The only place that knows what the product is called and where it lives. */
export const product = {
  name: "Горыныч",
  /** The same for the English page, and for files and links. */
  latin: "Gorynych",
  repository: "https://github.com/LUTIISS/Gorynych",
  /** Without a slash at the end. The page is served from the root of it, and the build writes this name into CNAME. */
  address: "https://gorynych.dev",
  /** What a release on GitHub is made of. */
  download: "Gorynych-macOS.zip",
  /**
   * The English page at /en/. Its words are written (text.ts), but in the window beside them the app still speaks Russian.
   * When it speaks English, and the scenes are taken from it (scenes/), this is the switch.
   */
  english: false,
};
