import { expect, it } from "vitest";
import { isOnTheMac, siteOf } from "./site";

it("knows an address that is good on the Mac alone", () => {
  for (const one of ["http://localhost:5173", "http://127.0.0.1:3000/a", "http://[::1]:8080/", "https://shop.localhost/", "HTTP://LOCALHOST:1"]) {
    expect(isOnTheMac(one), one).toBe(true);
  }
  for (const one of ["https://example.com", "http://localhost.example.com", "localhost:5173", "http://", "mailto:me@localhost", "file:///localhost"]) {
    expect(isOnTheMac(one), one).toBe(false);
  }
});

it("asks for the port and for the way within the site", () => {
  expect(siteOf("http://localhost:5173/shop?page=2#top")).toEqual({ port: 5173, way: "/shop?page=2#top" });
  expect(siteOf("http://127.0.0.1")).toEqual({ port: 80, way: "/" });
  // Those the Mac cannot hand over yet.
  expect(siteOf("https://localhost:5173")).toBeUndefined();
  expect(siteOf("http://shop.localhost:1355")).toBeUndefined();
  expect(siteOf("https://example.com")).toBeUndefined();
});
