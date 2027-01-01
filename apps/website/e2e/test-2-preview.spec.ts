import { expect, test } from "@playwright/test";

test("device preview applies CSS viewport sizes without resetting design selections", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/test_2");
  const preview = page.locator('iframe[title="Главная Travel Club"]');
  const site = preview.contentFrame();

  await site.getByRole("button", { name: "Белый маршрут", exact: true }).click();
  await site.getByRole("button", { name: "Тарифы сразу", exact: true }).click();

  const presets = [
    { name: "Телефон", width: 390, height: 844 },
    { name: "Планшет", width: 768, height: 1024 },
    { name: "Ноутбук", width: 1366, height: 768 },
    { name: "Компьютер", width: 1920, height: 1080 },
    { name: "Мой экран", width: 1440, height: 900 },
  ];

  const menu = page.getByRole("button", { name: /^Устройства:/ });
  for (const { name, width, height } of presets) {
    await menu.click();
    await page.getByRole("group", { name: "Размер предпросмотра" }).getByRole("button", { name: new RegExp(name) }).click();
    await expect.poll(() => site.locator("html").evaluate(element => {
      const viewport = element.ownerDocument.defaultView!;
      return [viewport.innerWidth, viewport.innerHeight];
    })).toEqual([width, height]);
    await expect(site.getByRole("button", { name: "Белый маршрут", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(site.locator("#formats details")).toHaveAttribute("open", "");
  }

  await menu.click();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveAttribute("aria-expanded", "false");
  await expect(menu).toBeFocused();

  await site.getByRole("link", { name: "Выбрать услугу", exact: true }).click();
  await expect.poll(() => site.locator("html").evaluate(element => element.ownerDocument.location.hash)).toBe("#formats");
  await site.getByRole("link", { name: "Читать дальше" }).first().click();
  await expect(page).toHaveURL(/\/stories\/china$/);
});

for (const [width, height] of [[320, 740], [390, 844], [414, 896], [768, 1024], [844, 390], [1366, 768], [1920, 1080]]) {
  test(`each design fits a ${width} × ${height} viewport`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/test_2/frame");
    await expect(page.locator("h1")).toBeVisible();

    const variantGroups = ["Первый экран", "Оформление услуг", "Показ тарифов Travel Design",
      "Цвет следующей поездки", "Фон архива", "Наш подход", "Финальный блок"];
    for (const label of variantGroups) {
      const section = page.getByRole("group", { name: label, exact: true });
      const buttons = await section.getByRole("button").all();
      for (const button of buttons) {
        await button.click();
        await expect(button).toHaveAttribute("aria-pressed", "true");
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      }
    }
    await expect(page.locator("#field-notes article")).toHaveCount(3);
    expect(await page.locator("#field-notes article").evaluateAll(elements => elements.map(element => element.id)))
      .toEqual(["field-note-china", "field-note-madagascar", "field-note-thailand"]);
  });
}
