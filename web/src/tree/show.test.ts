import { describe, expect, it } from "vitest";
import type { Chat, Project } from "@/api/types";
import { lyingAt } from "./show";

const projects = [
  { id: "shop", path: "/Users/me/shop" },
  { id: "site", path: "/Users/me/shop/site" },
] as Project[];
const chat = { projectId: "shop", folder: "/Users/me/shop-trees/cart" } as Chat;

describe("where a file lies", () => {
  it("is the nearest project around it", () => {
    expect(lyingAt("/Users/me/shop/src/cart.ts", projects, undefined)).toEqual({ projectId: "shop", way: "src/cart.ts" });
    expect(lyingAt("/Users/me/shop/site/index.html", projects, undefined)).toEqual({ projectId: "site", way: "index.html" });
  });

  it("is the working copy of the chat, when it is a file of that", () => {
    expect(lyingAt("/Users/me/shop-trees/cart/a.ts", projects, chat)).toEqual({ projectId: "shop", at: chat.folder, way: "a.ts" });
    expect(lyingAt("/Users/me/shop/a.ts", projects, chat)).toEqual({ projectId: "shop", way: "a.ts" });
    // The folder of the project is no copy of it.
    expect(lyingAt("/Users/me/shop/a.ts", projects, { ...chat, folder: "/Users/me/shop" })).toEqual({ projectId: "shop", way: "a.ts" });
  });

  it("is nowhere for a file that only has a similar name, or lies beside all of them", () => {
    expect(lyingAt("/Users/me/shop-old/a.ts", projects, undefined)).toBeUndefined();
    expect(lyingAt("/Users/me/Desktop/a.pdf", projects, chat)).toBeUndefined();
  });
});
