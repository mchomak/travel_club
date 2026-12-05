import { expect, test } from "@playwright/test";

test("test_3 navigation links and hero photo editor remain clickable", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/test_3");
  await page.getByRole("link", { name: "Наши форматы" }).click({ timeout: 5000 });
  await expect(page).toHaveURL(/#formats$/);
  await page.getByRole("link", { name: "Сначала сравнить форматы" }).click({ timeout: 5000 });
  await expect(page).toHaveURL(/#formats$/);
  await page.locator("#hero").scrollIntoViewIfNeeded();
  await page.getByRole("button", { name: /Показать кнопку редактирования/ }).first().click({ position: { x: 30, y: 120 }, timeout: 5000 });
  await expect(page.getByRole("button", { name: /Редактировать фото/ }).first()).toBeVisible();
});
