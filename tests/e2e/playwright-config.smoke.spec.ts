import { expect, test } from "@playwright/test";

test("uses an approved viewport project", ({}, testInfo) => {
  const viewport = testInfo.project.use.viewport;

  expect(["desktop", "mobile"]).toContain(testInfo.project.name);
  expect(viewport).toBeDefined();
  expect(viewport?.width).toBe(testInfo.project.name === "desktop" ? 1280 : 390);
  expect(viewport?.height).toBe(testInfo.project.name === "desktop" ? 720 : 844);
});
