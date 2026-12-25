import { hindrances, inRussian, pastTheEdge, tooSmall } from "./checks.ts";
import { test } from "./face-steps.ts";
import { type PhoneScene, phoneScenes } from "./phone-scenes.ts";
import { expect } from "./setup.ts";

const softly = expect.configure({ soft: true });
const widths = (isMobile: boolean) => (isMobile ? [320, 360, 390, 834] : [768, 1280]);
const isOnlyFor = (scene: PhoneScene, isMobile: boolean) => scene.onlyTouch === true && !isMobile;

for (const scene of phoneScenes) {
  test(`${scene.name} can be read and reached by everyone, on any screen and in both themes`, async ({
    page,
    context,
    core,
    phone,
    isMobile,
  }) => {
    test.skip(isOnlyFor(scene, isMobile), "only on an iPhone or an iPad");
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
    await scene.go({ page, context, core, phone });
    expect.soft(await hindrances(page), "dark").toEqual([]);
    await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
    expect.soft(await hindrances(page), "light").toEqual([]);
    if (isMobile) expect.soft(await tooSmall(page), "for a finger").toEqual([]);
    for (const width of widths(isMobile)) {
      await page.setViewportSize({ width, height: 780 });
      await softly.poll(() => pastTheEdge(page), { message: `${width} px` }).toEqual({ past: [], sideways: [] });
    }
  });
}

test.describe("in English", () => {
  test.use({ language: "en" });

  for (const scene of phoneScenes) {
    test(`${scene.name} has its place as well, and nothing Russian is left on it`, async ({ page, context, core, phone, isMobile }) => {
      test.skip(isOnlyFor(scene, isMobile), "only on an iPhone or an iPad");
      await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
      await scene.go({ page, context, core, phone });
      expect.soft(await inRussian(page)).toEqual([]);
      expect.soft(await hindrances(page)).toEqual([]);
      if (isMobile) expect.soft(await tooSmall(page), "for a finger").toEqual([]);
      for (const width of widths(isMobile)) {
        await page.setViewportSize({ width, height: 780 });
        await softly.poll(() => pastTheEdge(page), { message: `${width} px` }).toEqual({ past: [], sideways: [] });
      }
    });
  }
});
