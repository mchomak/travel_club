import { createServer, type Server } from "node:http";
import { expect, test } from "@playwright/test";

const token = "a".repeat(43);
const place = (name: string, latitude: number, longitude: number) => ({ name, latitude, longitude });
const trip = {
  client_title: "Путешествие по Японии", start_date: "2027-04-10", end_date: "2027-04-11", participants: 3,
  client_note: "Проверьте документы перед поездкой.", general_items: [
    { type: "hotel", title: "Отель у вокзала", external_url: "https://example.com/hotel" },
    { type: "insurance", title: "Страхование", external_url: "javascript:alert(1)" },
  ], days: [{ date: "2027-04-10", title: "День в Токио", city: "Токио", items: [
    { type: "activity", title: "Прогулка по саду", start_time: "10:00", end_time: "11:00", departure_utc_offset_minutes: 180, arrival_utc_offset_minutes: 180, description: "Вход через северные ворота.", client_note: "Возьмите воду.", stages: [{ id: "one", title: "Встреча у ворот", start_time: "10:00", notes: "У северного входа" }, { id: "two", title: "Прогулка", start_time: "10:15" }], map_place: place("Сад", 35.68, 139.76), external_url: "https://example.com/garden" },
    { type: "transfer", subtype: "taxi", title: "Переезд к музею", start_time: "11:30", end_time: "12:00", movement: { mode: "drive", duration_seconds: 1500 }, map_place: place("Сад", 35.68, 139.76), map_end_place: place("Музей", 35.69, 139.77), external_url: "https://example.com/garden" },
    { type: "transfer", subtype: "ferry", title: "Паром", description: "Посадка на паром.", map_place: place("Причал", 35.7, 139.8) },
  ] }, { date: "2027-04-11", title: "Свободный день", items: [] }],
};

let backend: Server;
test.skip(process.env.BACKEND_URL !== "http://127.0.0.1:45871", "Requires Website configured with the isolated fixture backend at 127.0.0.1:45871.");
test.beforeAll(async () => {
  backend = createServer((request, response) => {
    if (request.url !== `/api/public/trips/${token}`) { response.writeHead(404).end(); return; }
    response.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(trip));
  });
  await new Promise<void>((resolve, reject) => backend.once("error", reject).listen(45871, "127.0.0.1", resolve));
});
test.afterAll(async () => { if (backend?.listening) await new Promise<void>((resolve, reject) => backend.close(error => error ? reject(error) : resolve())); });

test("public itinerary works at desktop and mobile widths with isolated fixture data", async ({ page }, testInfo) => {
  for (const viewport of [{ width: 2048, height: 1100 }, { width: 1024, height: 768 }, { width: 1280, height: 800 }, { width: 1366, height: 768 }, { width: 1440, height: 900 }, { width: 1920, height: 1080 }, { width: 768, height: 1024 }, { width: 390, height: 844 }, { width: 320, height: 800 }]) {
    await page.setViewportSize(viewport);
    await page.goto(`/trip/${token}`);
    await expect(page.getByRole("heading", { name: "Путешествие по Японии" })).toBeVisible();
    await page.getByRole("button", { name: "Практический план", exact: true }).click();
    const day = page.getByRole("region", { name: "Практический план: день 1" });
    await day.getByRole("heading", { name: "Карта дня" }).scrollIntoViewIfNeeded();
    const marker = day.getByRole("button", { name: "Выбрать место: Сад" });
    const event = day.getByRole("button", { name: "Выбрать событие: Прогулка по саду" });
    await marker.click();
    await expect(event).toHaveAttribute("aria-pressed", "true");
    if (viewport.width === 1280) {
      await day.getByRole("button", { name: "Приблизить карту" }).click();
      const position = await marker.getAttribute("transform");
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await page.waitForTimeout(300);
      await day.getByRole("heading", { name: "Карта дня" }).scrollIntoViewIfNeeded();
      await expect(marker).toHaveAttribute("transform", position!);
      await expect(event).toHaveAttribute("aria-pressed", "true");
    }
    const transfer = day.getByRole("button", { name: /Переезд к музею/ });
    const transferCard = transfer.locator("xpath=ancestor::li[1]");
    const activityCard = event.locator("xpath=ancestor::li[1]");
    const transferTime = transferCard.getByText("11:30–12:00");
    const duration = transferCard.getByText("30 мин", { exact: true });
    await expect(transferTime).toBeVisible();
    await expect(duration).toBeVisible();
    expect((await duration.boundingBox())!.y).toBeGreaterThan((await transferTime.boundingBox())!.y);
    const icon = '[class*="eventIcon"]';
    const pin = '[class*="eventMapPin"]';
    for (const selector of [icon, pin]) {
      expect((await transferCard.locator(selector).boundingBox())!.x).toBeCloseTo((await activityCard.locator(selector).boundingBox())!.x, 0);
    }
    await transfer.click();
    await expect(transfer).toHaveAttribute("aria-expanded", "true");
    await expect(day.getByRole("button", { name: "Выбрать место: Музей" })).toHaveCount(0);
    await expect(day.getByRole("button", { name: "Выбрать место: Причал" })).toBeVisible();
    await expect(day.getByText("Посадка на паром.")).toBeVisible();
    const mapPin = day.getByRole("button", { name: "Открыть точки в Google Maps" });
    await mapPin.click();
    await expect(day.getByRole("link", { name: "Отправление" })).toHaveAttribute("href", /35\.68%2C139\.76/);
    await expect(day.getByRole("link", { name: "Прибытие" })).toHaveAttribute("href", /35\.69%2C139\.77/);
    await page.keyboard.press("Escape");
    await expect(mapPin).toHaveAttribute("aria-expanded", "false");
    await expect(day.getByLabel("На автомобиле · 25 мин")).toBeVisible();
    await expect(day.getByText("Вход через северные ворота.")).toBeVisible();
    const eventLayout = await event.locator("xpath=ancestor::li[1]").evaluate(element => {
      const time = element.querySelector<HTMLElement>('[class*="eventTime"]')!.getBoundingClientRect();
      const heading = element.querySelector<HTMLElement>('h4')!.getBoundingClientRect();
      return { time, heading };
    });
    if (viewport.width <= 720) expect(eventLayout.time.bottom).toBeLessThanOrEqual(eventLayout.heading.top);
    else expect(eventLayout.time.right).toBeLessThanOrEqual(eventLayout.heading.left);
    const program = day.locator("details").filter({ hasText: "Программа события · 2 этапа" });
    await expect(program).not.toHaveAttribute("open", "");
    await program.locator(":scope > summary").focus();
    await page.keyboard.press("Enter");
    await expect(program.getByText("Встреча у ворот")).toBeVisible();
    await program.getByText("Встреча у ворот").click();
    await expect(program.getByText("У северного входа")).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
    await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
    await expect(program).toHaveAttribute("open", "");
    await expect(day.getByRole("link", { name: "Открыть Сад в Google Maps" })).toHaveAttribute("href", /google\.com\/maps/);
    const resources = page.getByRole("region", { name: "Полезные ссылки" });
    await resources.getByText("Экскурсии и впечатления").click();
    await resources.getByText("Проживание").click();
    await expect(resources.getByRole("link")).toHaveCount(2);
    await resources.scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath(`resources-${viewport.width}.png`) });
    await expect(resources.getByText("Страховка и связь")).toHaveCount(0);
    await expect(day.getByRole("heading", { name: "Карта дня" })).toBeVisible();
    await expect(marker).toBeVisible();
    const widths = await page.evaluate(() => ({ viewport: document.documentElement.clientWidth, document: document.documentElement.scrollWidth, body: document.body.scrollWidth }));
    expect(widths.document).toBeLessThanOrEqual(widths.viewport);
    expect(widths.body).toBeLessThanOrEqual(widths.viewport);
    const layout = await day.evaluate(element => {
      const grid = element.querySelector<HTMLElement>('[class*="practicalGrid"]')!;
      const itinerary = element.closest<HTMLElement>('article')!;
      const map = grid.children[0].getBoundingClientRect();
      const events = grid.children[1].getBoundingClientRect();
      return { grid: grid.getBoundingClientRect().width, itinerary: itinerary.getBoundingClientRect().width, map, events };
    });
    expect(layout.grid).toBeCloseTo(layout.itinerary, 0);
    if (viewport.width >= 1024) {
      expect(layout.map.right).toBeLessThan(layout.events.left);
    } else {
      expect(layout.map.bottom).toBeLessThan(layout.events.top);
    }
    if (viewport.width === 2048) expect(layout.itinerary).toBe(1400);
    await day.scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath(`trip-${viewport.width}.png`) });
    await page.getByRole("button", { name: "Обзор поездки" }).click();
    await expect(page.getByRole("heading", { name: "Программа по дням" })).toBeVisible();
  }
});
