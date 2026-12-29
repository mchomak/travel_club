import { selectBrand } from "./brand-select";
import { expect, test } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { newTrip } from "../src/lib/trip-ui";
import type { TripDocument } from "../src/lib/contracts";
import { database } from "./test-database";
import { productFixture, prototypeFixture, scenario } from "./ui-1-fixture";

test.skip(process.env.CONSTRUCTOR_UI1 !== "1", "Set CONSTRUCTOR_UI1=1 to record the synthetic baseline.");
const login = `ui1-${randomBytes(6).toString("hex")}`;
const password = randomBytes(32).toString("base64url");
const headers = { "X-Requested-With": "TravelClub" };

const sizes = [{ width: 1440, height: 1000 }, { width: 820, height: 1180 }, { width: 1180, height: 820 }];
const sections = [["calendar", "Календарь"], ["day", "День"], ["review", "Проверка"], ["map", "Карта"], ["notes", "Заметки"], ["client", "Клиентская редакция"], ["budget", "Бюджет"]] as const;

test.beforeAll(() => {
  database("import json,sys; from app.db import SessionLocal; from app.bootstrap import create_admin; p=json.load(sys.stdin); db=SessionLocal(); create_admin(db,p['login'],p['password']); db.close()", { login, password });
});
test.afterAll(() => {
  // Opt-in comparison runs keep their synthetic account and trip. The default
  // baseline cleanup remains unchanged for other authorized uses.
  if (process.env.CONSTRUCTOR_UI_COMPARE_KEEP === "1") return;
  database("import json,sys; from sqlalchemy import select,delete; from app.db import SessionLocal; from app.models import User,Trip,LoginAttempt; p=json.load(sys.stdin); db=SessionLocal(); user=db.scalar(select(User).where(User.login==p['login'])); db.execute(delete(Trip).where(Trip.created_by==user.id)) if user else None; db.delete(user) if user else None; db.execute(delete(LoginAttempt).where(LoginAttempt.login==p['login'])); db.commit(); db.close()", { login });
});

test("record seven sections at three sizes", async ({ browser, page }) => {
  test.setTimeout(240000);
  // A fresh directory for every run prevents overwriting the UI-1 baseline or
  // artifacts from a prior comparison, including partially completed runs.
  const output = await mkdtemp(path.join(tmpdir(), "travel-club-ui-comparison-"));
  console.info(`UI comparison artifacts: ${output}`);
  await writeFile(path.join(output, "README.txt"),
    "Synthetic UI-1 fixture; product and prototype, 1440x1000, 820x1180, 1180x820. Browser emulation is not physical iPad or a live map-provider check.\n");
  if (process.env.CONSTRUCTOR_UI_COMPARE_KEEP === "1") {
    await writeFile(path.join(output, "synthetic-data.json"), JSON.stringify({
      login, backendContainer: process.env.PLAYWRIGHT_BACKEND_CONTAINER, baseURL: process.env.PLAYWRIGHT_BASE_URL,
    }, null, 2));
  }
  expect((await page.request.post("/api/auth/login", { headers, data: { login, password } })).ok()).toBe(true);
  const created = await page.request.post("/api/trips", { headers, data: { ...newTrip(), internal_title: scenario.title, client_title: scenario.title, participants: scenario.participants, start_date: scenario.dates[0], end_date: scenario.dates[6] } });
  expect(created.ok()).toBe(true);
  const trip = await created.json() as TripDocument;
  if (process.env.CONSTRUCTOR_UI_COMPARE_KEEP === "1") {
    await writeFile(path.join(output, "synthetic-data.json"), JSON.stringify({
      login, tripId: trip.id, backendContainer: process.env.PLAYWRIGHT_BACKEND_CONTAINER,
      baseURL: process.env.PLAYWRIGHT_BASE_URL,
    }, null, 2));
  }
  const seeded = await page.request.put(`/api/trips/${trip.id}`, { headers, data: { ...productFixture(trip), version: trip.version } });
  expect(seeded.ok(), await seeded.text()).toBe(true);

  // All dev-origin requests except the page assets are blocked, including prototype draft/API.
  const prototype = await browser.newContext();
  await prototype.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin !== "http://127.0.0.1:3101" || url.pathname.startsWith("/api/") || url.pathname.endsWith("/draft")) return route.abort();
    return route.continue();
  });
  await prototype.addInitScript(tripData => localStorage.setItem("travel-club:trip-builder-prototype:v1", JSON.stringify({ document: JSON.stringify({ format: "travel-club-trip-prototype", version: 1, trip: tripData }), history: [], deferred: [] })), prototypeFixture());
  const reference = await prototype.newPage();
  page.setDefaultTimeout(10000);
  reference.setDefaultTimeout(10000);
  try {
    for (const size of sizes) {
      // Every size starts with a fresh browser store: the deliberate invalid
      // editor state in one capture must not leak into the next size.
      const product = await browser.newContext({ viewport: size, baseURL: process.env.PLAYWRIGHT_BASE_URL });
      const page = await product.newPage();
      page.setDefaultTimeout(10000);
      expect((await page.request.post("/api/auth/login", { headers, data: { login, password } })).ok()).toBe(true);
      await reference.setViewportSize(size);
      for (const [section, label] of sections) {
        await page.goto(`/admin/trips/${trip.id}?section=${section}&day=${trip.days[1].id}`);
        if (section === "client") await expect(page.getByRole("region", { name: "Клиентская редакция" })).toBeVisible();
        else await expect(page.getByText(scenario.title).first()).toBeVisible();
        await reference.goto("http://127.0.0.1:3101/dev/trip-builder-prototype?workspace=1");
        await reference.getByRole("navigation", { name: "Представления маршрута" }).getByRole("button", { name: label }).click();
        await expect(reference.getByText(scenario.title).first()).toBeVisible();
        if (section === "calendar") {
          const metrics = await page.locator(".trip-calendar-scroll").evaluate(scroll => {
            const box = scroll.getBoundingClientRect();
            const first = scroll.querySelector<HTMLElement>(".trip-calendar-day");
            if (!first) throw new Error("Calendar grid is missing");
            const day = first.getBoundingClientRect();
            const hour = day.height / 24;
            const header = scroll.querySelector<HTMLElement>(".trip-calendar-header")?.getBoundingClientRect();
            const hotels = scroll.querySelector<HTMLElement>(".trip-calendar-hotels")?.getBoundingClientRect();
            const visibleTop = Math.max(box.top, header?.bottom ?? box.top, hotels?.bottom ?? box.top);
            const visibleBottom = Math.min(box.bottom, innerHeight);
            const labels = Array.from(scroll.querySelectorAll<HTMLElement>('.trip-calendar-day-heading strong, [class*="daySummary"]'));
            const truncatedLabels = labels.filter(label => label.scrollWidth > label.clientWidth + 1 || label.scrollHeight > label.clientHeight + 1).length;
            const targets = Array.from(scroll.querySelectorAll<HTMLElement>('.trip-calendar-day-edit')).map(element => element.getBoundingClientRect());
            const smallestEditTarget = Math.min(...targets.map(target => Math.min(target.width, target.height)));
            return { visibleGridTop: Math.round(visibleTop), scrollTop: scroll.scrollTop, visibleStartHour: Math.max(0, (visibleTop - day.top) / hour), visibleEndHour: Math.min(24, (visibleBottom - day.top) / hour), columns: scroll.querySelectorAll(".trip-calendar-day").length, truncatedLabels, editTargets: targets.length, smallestEditTarget };
          });
          const prototypeGridTop = await reference.locator(".trip-calendar-scroll").evaluate(scroll => {
            const box = scroll.getBoundingClientRect();
            const header = scroll.querySelector<HTMLElement>(".trip-calendar-header")?.getBoundingClientRect();
            const hotels = scroll.querySelector<HTMLElement>(".trip-calendar-hotels")?.getBoundingClientRect();
            return Math.round(Math.max(box.top, header?.bottom ?? box.top, hotels?.bottom ?? box.top));
          });
          await writeFile(path.join(output, `${size.width}x${size.height}-calendar-metrics.json`), JSON.stringify({ ...metrics, prototypeGridTop }, null, 2));
          expect(metrics.columns).toBe(7);
          expect(metrics.truncatedLabels).toBe(0);
          expect(metrics.editTargets).toBe(7);
          expect(metrics.smallestEditTarget).toBeGreaterThanOrEqual(44);
        }
        await page.screenshot({ animations: "disabled", path: path.join(output, `${size.width}x${size.height}-${section}-product.png`) });
        await reference.screenshot({ animations: "disabled", path: path.join(output, `${size.width}x${size.height}-${section}-prototype.png`) });
      }
      // The trip-date control exists only in the product, not the prototype.
      await page.goto(`/admin/trips/${trip.id}?section=calendar`);
      const commands = page.getByRole("button", { name: "Команды поездки" });
      await commands.click();
      await expect(commands).toHaveAttribute("aria-expanded", "true");
      await page.getByRole("button", { name: "Даты поездки", exact: true }).click();
      const datePanel = page.getByRole("dialog", { name: "Даты поездки" });
      await expect(datePanel).toBeVisible();
      await datePanel.getByRole("button", { name: "Открыть календарь" }).first().click();
      const picker = page.getByRole("dialog", { name: "Выбор даты" });
      await expect(picker).toBeVisible();
      const month = picker.getByRole("combobox", { name: "Месяц" });
      const year = picker.getByRole("spinbutton", { name: "Год" });
      await expect(month).toBeVisible(); await expect(year).toBeVisible();
      const monthBox = await month.boundingBox(), yearBox = await year.boundingBox();
      expect(monthBox).not.toBeNull(); expect(yearBox).not.toBeNull();
      expect(monthBox!.x + monthBox!.width).toBeLessThanOrEqual(yearBox!.x + 1);
      await page.screenshot({ animations: "disabled", path: path.join(output, `${size.width}x${size.height}-date-picker-product.png`) });
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog", { name: "Выбор даты" })).toBeHidden();
      await datePanel.getByRole("button", { name: "Отмена", exact: true }).click();
      await expect(datePanel).toBeHidden();
      await page.goto(`/admin/trips/${trip.id}?section=day&day=${trip.days[1].id}`);
      await reference.goto("http://127.0.0.1:3101/dev/trip-builder-prototype?workspace=1");
      await reference.getByRole("navigation", { name: "Представления маршрута" }).getByRole("button", { name: "День" }).click();
      await page.getByRole("button", { name: new RegExp(scenario.activity) }).click();
      await reference.getByRole("button", { name: new RegExp(scenario.activity) }).first().click();
      await page.screenshot({ animations: "disabled", path: path.join(output, `${size.width}x${size.height}-editor-product.png`) });
      await reference.screenshot({ animations: "disabled", path: path.join(output, `${size.width}x${size.height}-editor-prototype.png`) });
      await page.locator("strong").filter({ hasText: /^Маршрут$/ }).click();
      await page.getByLabel("Название события").fill("");
      await reference.getByLabel("Название *").fill("");
      await page.getByRole("button", { name: "Сохранить", exact: true }).click();
      await reference.getByRole("button", { name: "Сохранить", exact: true }).click();
      await expect(page.locator('[aria-invalid="true"]').first()).toBeVisible();
      await expect(reference.locator('[aria-invalid="true"]').first()).toBeVisible();
      await page.screenshot({ animations: "disabled", path: path.join(output, `${size.width}x${size.height}-error-product.png`) });
      await reference.screenshot({ animations: "disabled", path: path.join(output, `${size.width}x${size.height}-error-prototype.png`) });
      page.once("dialog", dialog => void dialog.accept());
      await page.goto(`/admin/trips/${trip.id}?section=day&day=${trip.days[6].id}`);
      await reference.goto("http://127.0.0.1:3101/dev/trip-builder-prototype?workspace=1");
      await reference.getByRole("navigation", { name: "Представления маршрута" }).getByRole("button", { name: "День" }).click();
      await reference.getByRole("navigation", { name: "Дни поездки" }).getByRole("button").nth(6).click();
      await page.screenshot({ animations: "disabled", path: path.join(output, `${size.width}x${size.height}-empty-day-product.png`) });
      await reference.screenshot({ animations: "disabled", path: path.join(output, `${size.width}x${size.height}-empty-day-prototype.png`) });
      await product.close();
    }

    // Exercise real controls only after the comparable images are recorded.
    // All writes are to this run's synthetic trip; nothing is deleted.
    await page.goto(`/admin/trips/${trip.id}?section=calendar&day=${trip.days[1].id}`);
    await page.getByRole("button", { name: "Добавить событие", exact: true }).click();
    const form = page.getByRole("dialog");
    await selectBrand(form.getByRole("combobox", { name: "Тип события", exact: true }), "flight");
    await selectBrand(form.getByRole("combobox", { name: "Подкатегория", exact: true }), "none");
    await form.getByLabel("Название события").fill("Синтетический рейс для проверки");
    await form.getByRole("button", { name: "Сохранить", exact: true }).click();
    await expect.poll(async () => ((await (await page.request.get(`/api/trips/${trip.id}`)).json()) as TripDocument).items.some(item => item.title === "Синтетический рейс для проверки"), { timeout: 20000 }).toBe(true);
    await page.getByRole("navigation", { name: "Разделы поездки" }).getByRole("button", { name: "Заметки" }).click();
    await page.getByLabel("Новое дело").fill("Синтетическая проверка действий");
    await page.getByRole("button", { name: "Добавить", exact: true }).click();
    await expect.poll(async () => ((await (await page.request.get(`/api/trips/${trip.id}`)).json()) as TripDocument).tasks?.some(task => task.text === "Синтетическая проверка действий"), { timeout: 20000 }).toBe(true);
    await page.getByRole("navigation", { name: "Разделы поездки" }).getByRole("button", { name: "Карта" }).click();
    await selectBrand(page.getByRole("region", { name: "Карта дня" }).getByRole("combobox", { name: "День" }), trip.days[0].id);
    await expect(page).toHaveURL(new RegExp(`day=${trip.days[0].id}`));
    await page.getByRole("navigation", { name: "Разделы поездки" }).getByRole("button", { name: "Проверка" }).click();
    await page.getByText("Фильтры и выбор замечаний").click();
    await selectBrand(page.getByRole("combobox", { name: "Категория" }), "finance");
    await expect(page.getByText("Стоимость ожидает уточнения; смета неполная.").first()).toBeVisible();
    await page.getByRole("navigation", { name: "Разделы поездки" }).getByRole("button", { name: "Бюджет" }).click();
    await selectBrand(page.getByRole("combobox", { name: "Способ расчёта цены" }), "target_margin");
    await expect.poll(async () => ((await (await page.request.get(`/api/trips/${trip.id}`)).json()) as TripDocument).pricing_mode, { timeout: 20000 }).toBe("target_margin");
    await page.getByRole("navigation", { name: "Разделы поездки" }).getByRole("button", { name: "Клиентская редакция" }).click();
    const intro = page.getByLabel("Изменить: Вступление");
    await intro.click();
    await intro.locator("..").locator("textarea").fill("Синтетический клиентский текст");
    await page.getByRole("button", { name: "Сохранить", exact: true }).click();
    await expect.poll(async () => ((await (await page.request.get(`/api/trips/${trip.id}`)).json()) as TripDocument).client_note, { timeout: 20000 }).toBe("Синтетический клиентский текст");
    const showPreview = page.getByRole("button", { name: "Показать предпросмотр" });
    if (await showPreview.isVisible()) await showPreview.click();
    await expect(page.getByTitle("Предпросмотр клиентской программы")).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    const mobile = await page.evaluate(() => ({ viewport: document.documentElement.clientWidth, documentWidth: document.documentElement.scrollWidth }));
    await writeFile(path.join(output, "390x844-client-metrics.json"), JSON.stringify(mobile, null, 2));
    await page.screenshot({ animations: "disabled", path: path.join(output, "390x844-client-product.png") });
    expect(mobile.documentWidth).toBeLessThanOrEqual(mobile.viewport + 1);
  } finally { await prototype.close(); }
});


test.describe("touch", () => {
  test.use({ hasTouch: true, viewport: { width: 1180, height: 820 } });
  test("touch opens and cancels a synthetic calendar event", async ({ page }) => {
  test.setTimeout(45000);
  await page.setViewportSize({ width: 1180, height: 820 });
  expect((await page.request.post("/api/auth/login", { headers, data: { login, password }, timeout: 10000 })).ok()).toBe(true);
  const created = await page.request.post("/api/trips", { headers, data: { ...newTrip(), internal_title: "Синтетический touch", client_title: "Синтетический touch", participants: scenario.participants, start_date: scenario.dates[0], end_date: scenario.dates[6] }, timeout: 10000 });
  expect(created.ok()).toBe(true);
  const trip = await created.json() as TripDocument;
  const output = await mkdtemp(path.join(tmpdir(), "travel-club-ui-touch-"));
  await writeFile(path.join(output, "synthetic-data.json"), JSON.stringify({ login, tripId: trip.id, backendContainer: process.env.PLAYWRIGHT_BACKEND_CONTAINER, baseURL: process.env.PLAYWRIGHT_BASE_URL }, null, 2));
  console.info(`Touch fixture: ${output}`);
  const seeded = await page.request.put(`/api/trips/${trip.id}`, { headers, data: { ...productFixture(trip), version: trip.version }, timeout: 10000 });
  expect(seeded.ok()).toBe(true);
  await page.goto(`/admin/trips/${trip.id}?section=calendar&day=${trip.days[1].id}`, { timeout: 15000 });
  const card = page.getByRole("button", { name: /Открыть.*Прогулка/ }).first();
  await card.tap({ timeout: 10000 });
  await expect(page.getByRole("dialog")).toBeVisible({ timeout: 10000 });
  const route = page.getByRole("dialog").locator("strong").filter({ hasText: /^Маршрут$/ });
  if (await route.isVisible()) await route.tap();
  const titleField = page.getByRole("dialog").getByLabel("Название события");
  await titleField.scrollIntoViewIfNeeded();
  await expect(titleField).toBeVisible();
  const fieldBox = await titleField.boundingBox();
  const saveBox = await page.getByRole("dialog").getByRole("button", { name: "Сохранить", exact: true }).boundingBox();
  expect(fieldBox).not.toBeNull(); expect(saveBox).not.toBeNull();
  expect(fieldBox!.y + fieldBox!.height).toBeLessThanOrEqual(saveBox!.y);
  const cancel = page.getByRole("dialog").getByRole("button", { name: "Отмена", exact: true });
  await expect(cancel).toBeVisible();
  await cancel.tap({ timeout: 10000 });
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
});
