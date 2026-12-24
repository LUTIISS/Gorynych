import { createStore } from "./store";

/** This phone has just been connected in a browser, and may become an app now. The chats load meanwhile. */
export const welcome = createStore(false);
