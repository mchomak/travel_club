import { expect, test } from "@playwright/test";

test("test_3 navigation links and hero photo editor remain clickable", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/test_3/frame");
  await page.getByRole("link", { name: "Выбрать услугу", exact: true }).click({ timeout: 5000 });
  await expect(page).toHaveURL(/#formats$/);
  await page.getByRole("link", { name: "Сначала сравнить форматы" }).click({ timeout: 5000 });
  await expect(page).toHaveURL(/#formats$/);
  await page.locator("#hero").scrollIntoViewIfNeeded();
  await page.getByRole("button", { name: /Показать кнопку редактирования/ }).first().click({ position: { x: 30, y: 120 }, timeout: 5000 });
  await expect(page.getByRole("button", { name: /Редактировать фото/ }).first()).toBeVisible();
});

test("edition controls stay outside the site and preserve independent choices on resize", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/test_3");
  const site = page.locator("iframe").contentFrame();
  await expect(site.locator("h1")).toBeVisible();
  const menu = page.locator("button[aria-expanded]").first();
  await expect(menu).toHaveText("Компьютер");
  const groups = page.getByRole("complementary").getByRole("group");
  await expect(groups).toHaveCount(11);
  for (const group of await groups.all()) {
    await expect(group.locator("[aria-pressed]")).toHaveCount(4);
  }
  await groups.first().getByRole("button", { name: "Смелый" }).click();
  await page.getByRole("group", { name: "Тарифы" }).getByRole("button", { name: "Правки" }).click();
  for (const [title, width, height] of [["Телефон", 390, 844], ["Планшет", 768, 1024], ["Ноутбук", 1366, 768], ["Компьютер", 1920, 1080]] as const) {
    await menu.click();
    await expect(page.getByText("Мой экран")).toHaveCount(0);
    await page.getByRole("group", { name: "Устройства" }).getByRole("button", { name: new RegExp(title) }).click();
    await expect.poll(() => site.locator("html").evaluate(el => {
      const view = el.ownerDocument.defaultView!;
      return [view.innerWidth, view.innerHeight];
    })).toEqual([width, height]);
    await expect(site.locator("#plans")).toHaveAttribute("data-edition", "2");
    await expect(site.locator("#formats")).toHaveAttribute("data-edition", "3");
  }
});

test("each mobile edition fits one country and the header on screen", async ({ page }) => {
  await page.goto("/test_3");
  await page.getByRole("button", { name: "Компьютер" }).click();
  await page.getByRole("button", { name: /Телефон/ }).click();
  const site = page.locator("iframe").contentFrame();
  const trips = site.locator("[data-country]");
  await expect(trips).toHaveCount(3);
  await site.locator("html").evaluate(el => el.ownerDocument.fonts.ready);
  for (const choice of await page.getByRole("group", { name: "Вся страница" }).getByRole("button").all()) {
    await choice.click();
    expect(await trips.evaluateAll(items => items.map(item => item.clientHeight + document.querySelector("header")!.clientHeight))).toEqual([844, 844, 844]);
    expect(await site.locator("html").evaluate(el => el.scrollWidth)).toBe(390);
    await expect(site.locator("main")).not.toContainText(/[↗→↑↓]/);
    await expect(site.getByRole("link", { name: "Читать дальше" })).toHaveCount(3);
  }
});
