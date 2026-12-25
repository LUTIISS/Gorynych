import { describe, expect, it } from "vitest";
import type { Chat } from "@/api/types";
import { projectAt } from "./here";

const chats = [{ id: "menu", projectId: "site" }] as Chat[];

describe("the project somebody is in", () => {
  it("is that of the open chat, of the page of a project, or the one a list is narrowed to", () => {
    expect(projectAt("/chat/menu", chats)).toBe("site");
    expect(projectAt("/project/my%20shop", chats)).toBe("my shop");
    expect(projectAt("/chats?q=menu&project=app", chats)).toBe("app");
    expect(projectAt("/board?project=app", chats)).toBe("app");
  });

  it("is not told by any other page", () => {
    for (const place of ["/", "/new", "/new?project=app", "/settings#look", "/chats", "/chat/gone", "/accounts"]) {
      expect(projectAt(place, chats), place).toBeUndefined();
    }
  });
});
