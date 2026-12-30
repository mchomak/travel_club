import { selectBrand } from "./brand-select";
import { recordSynthetic } from "./synthetic-fixture";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import type { TripDocument } from "../src/lib/contracts";
import { newItem, newTrip } from "../src/lib/trip-ui";
import { calculateTrip } from "../src/lib/pricing";
import { tripInput } from "../src/lib/trips";
import { database } from "./test-database";
import { requirePlaywrightBaseURL } from "./isolation-guard";

let login = "";
let password = "";
const apiHeaders = { "X-Requested-With": "TravelClub" };
let authCookies: Awaited<ReturnType<APIRequestContext["storageState"]>>["cookies"] = [];
test.beforeEach(async ({ playwright }) => {
  login = `fixture-constructor-${Date.now()}-${randomBytes(6).toString("hex")}`;
  password = randomBytes(32).toString("base64url");
  database("import json,sys; from app.db import SessionLocal; from app.bootstrap import create_admin; p=json.load(sys.stdin); db=SessionLocal(); create_admin(db,p['login'],p['password']); db.close()", { login, password });
  authCookies = [];
  const context = await playwright.request.newContext({ baseURL: requirePlaywrightBaseURL(process.env.PLAYWRIGHT_BASE_URL) });
  try {
    const response = await context.post("/api/auth/login", { headers: apiHeaders, data: { login, password } });
    expect(response.ok()).toBe(true);
    authCookies = (await context.storageState()).cookies.filter(cookie => cookie.name === "travel_session");
    expect(authCookies).toHaveLength(1);
  } finally {
    await context.dispose();
  }
});
test.afterEach(() => {
  if (process.env.CONSTRUCTOR_UI_COMPARE_KEEP === "1") return;
  // Each test owns a fresh random fixture identity and only its trips are removed.
  database("import json,sys; from sqlalchemy import select,delete; from app.db import SessionLocal; from app.models import User,Trip,LoginAttempt; p=json.load(sys.stdin); db=SessionLocal(); user=db.scalar(select(User).where(User.login==p['login'])); db.execute(delete(Trip).where(Trip.created_by==user.id)) if user else None; db.delete(user) if user else None; db.execute(delete(LoginAttempt).where(LoginAttempt.login==p['login'])); db.commit(); db.close()", { login });
});
async function saved(page: Page) {
  await expect(page.getByTestId("draft-status")).toContainText("На сервере", { timeout: 15000 });
}
async function unloadWouldWarn(page: Page) {
  return page.evaluate(() => {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });
}
async function fixtureTrip(page: Page) {
  await page.context().addCookies(authCookies);
  const response = await page.request.post("/api/trips", { headers: apiHeaders, data: { ...newTrip(), internal_title: "Проверка сохранения", start_date: "2026-10-01", end_date: "2026-10-05" } });
  expect(response.ok()).toBe(true);
  const trip = await response.json() as TripDocument;
  if (process.env.CONSTRUCTOR_UI_COMPARE_KEEP === "1") await recordSynthetic("constructor.spec.ts", login, trip.id);
  return trip;
}
async function updateFixture(page: Page, trip: TripDocument) {
  const response = await page.request.put(`/api/trips/${trip.id}`, { headers: apiHeaders, data: { ...tripInput(trip), version: trip.version } });
  expect(response.ok()).toBe(true);
  return await response.json() as TripDocument;
}

test("v2 program move keeps an overnight event and a stay after an offline edit and reload", async ({ page, context }) => {
  const trip = await fixtureTrip(page);
  const [first, next] = trip.days;
  const event = {
    ...newItem("other", first, "RUB", trip.start_date), title: "Ночное наблюдение",
    start_time: "23:30", end_time: "01:00", end_day_id: next.id, unit_price: "100",
  };
  const hotel = {
    ...newItem("hotel", first, "RUB", trip.start_date), title: "Гостиница",
    check_in: first.date, check_out: trip.days[2].date, check_in_time: "15:00",
    check_out_time: "11:00", unit_price: "250",
  };
  const seeded = await updateFixture(page, { ...trip, items: [
    ...[event, hotel].map(item => ({ ...item, original_amount: "0", normalized_amount: "0", rate_used: "1" })),
  ] });
  await page.goto(`/admin/trips/${trip.id}?section=calendar`);
  await expect(page.getByRole("region", { name: "Календарь поездки" })).toBeVisible();
  await context.setOffline(true);
  try {
    await page.getByRole("button", { name: "Команды поездки" }).click();
    await page.getByRole("button", { name: "Даты поездки", exact: true }).click();
    const panel = page.getByRole("dialog", { name: "Даты поездки" });
    await panel.getByRole("radio", { name: "Перенести программу" }).check();
    await panel.getByLabel("Новое начало").fill("2028-02-28");
    await panel.getByRole("button", { name: "Применить даты" }).click();
    await expect(page.getByTestId("draft-status")).toContainText("На устройстве");
  } finally {
    await context.setOffline(false);
  }
  await expect.poll(async () => {
    const response = await page.request.get(`/api/trips/${trip.id}`);
    return response.ok() ? (await response.json()).start_date : "";
  }, { timeout: 22000 }).toBe("2028-02-28");
  const reopened = await (await page.request.get(`/api/trips/${trip.id}`)).json() as TripDocument;
  expect(reopened.days.map(day => day.id)).toEqual(trip.days.map(day => day.id));
  expect(reopened.days[1].date).toBe("2028-02-29");
  expect(reopened.items.find(item => item.id === event.id)).toMatchObject({ day_id: first.id, end_day_id: next.id, end_time: "01:00:00" });
  expect(reopened.items.find(item => item.id === hotel.id)).toMatchObject({ check_in: "2028-02-28", check_out: "2028-03-01" });
  expect(reopened.calculation.cost_total).toBe(seeded.calculation.cost_total);
  await page.reload();
  await page.getByRole("navigation", { name: "Разделы поездки" }).getByRole("button", { name: "День", exact: true }).click();
  await expect(page.getByRole("region", { name: "Программа дня" })).toContainText("Ночное наблюдение");
});

test.describe("v2 tablet calendar and day", () => {
  test.use({ hasTouch: true, viewport: { width: 1180, height: 820 } });

  test("scrolls with an early swipe and moves a simple event only after a touch hold", async ({ page, context }) => {
    const trip = await fixtureTrip(page);
    const item = {
      ...newItem("activity", trip.days[0], "RUB", trip.start_date), title: "Событие для переноса",
      start_time: "09:00", end_time: "10:00", unit_price: "100",
      original_amount: "0", normalized_amount: "0", rate_used: "1",
    };
    await updateFixture(page, { ...trip, items: [item] });
    await page.goto(`/admin/trips/${trip.id}`);
    const card = page.getByRole("button", { name: /Открыть.*Событие для переноса/ });
    const scroller = page.locator(".trip-calendar-scroll");
    const cdp = await context.newCDPSession(page);
    const touch = (type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel", x?: number, y?: number) =>
      cdp.send("Input.dispatchTouchEvent", { type, touchPoints: x !== undefined && y !== undefined ? [{ x, y }] : [] });
    const center = async () => {
      await card.scrollIntoViewIfNeeded();
      const bounds = await card.boundingBox();
      if (!bounds) throw new Error("Timed event is outside the calendar.");
      return { x: Math.round(bounds.x + bounds.width / 2), y: Math.round(bounds.y + bounds.height / 2) };
    };
    let { x, y } = await center();
    const before = await scroller.evaluate(node => node.scrollTop);
    await touch("touchStart", x, y);
    await touch("touchMove", x, y - 28);
    await touch("touchMove", x, y - 85);
    await touch("touchEnd");
    await expect.poll(() => scroller.evaluate(node => node.scrollTop)).toBeGreaterThan(before);
    await expect(card).toHaveAccessibleName(/09:00 — 10:00/);
    ({ x, y } = await center());
    await touch("touchStart", x, y);
    await page.waitForTimeout(450);
    await touch("touchMove", x, y + 60);
    await touch("touchCancel");
    await expect(card).toHaveAccessibleName(/09:00 — 10:00/);
    ({ x, y } = await center());
    await touch("touchStart", x, y);
    await page.waitForTimeout(450);
    await touch("touchMove", x, y + 60);
    await touch("touchEnd");
    await expect(card).not.toHaveAccessibleName(/09:00 — 10:00/);
    await expect.poll(async () => {
      const response = await page.request.get(`/api/trips/${trip.id}`);
      if (!response.ok()) return "";
      const loaded = await response.json() as TripDocument;
      return loaded.items.length === 1 ? loaded.items[0].start_time : "";
    }, { timeout: 15000 }).toMatch(/^09:(30|45):00$/);
  });

  test("browses 30 days, edits a timed event and confirms a range change explicitly", async ({ page }, testInfo) => {
    const trip = await fixtureTrip(page);
    const last = trip.days.at(-1)!;
    const timed = {
      ...newItem("activity", last, "RUB", trip.start_date), title: "Прогулка по набережной",
      start_time: "09:00", end_time: "10:00", unit_price: "200",
    };
    await updateFixture(page, {
      ...trip, end_date: "2026-10-30", items: [{ ...timed, original_amount: "0", normalized_amount: "0", rate_used: "1" }],
    });
    const visual = process.env.CONSTRUCTOR_STAGE04_VISUAL;
    const capture = (name: string) => visual === "1" || visual === name
      ? page.screenshot({ path: testInfo.outputPath(`${name}.png`), animations: "disabled" }) : Promise.resolve();
    await page.goto(`/admin/trips/${trip.id}?section=calendar`);
    const calendar = page.getByRole("region", { name: "Календарь поездки" });
    const scale = calendar.getByRole("combobox", { name: "Масштаб календаря" });
    await selectBrand(scale, "7");
    await expect(calendar.getByRole("button", { name: "Следующие дни" })).toBeEnabled();
    expect(await calendar.locator(".trip-calendar-scroll").evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
    await capture("week");
    for (let pageIndex = 0; pageIndex < 4; pageIndex++) await calendar.getByRole("button", { name: "Следующие дни" }).click();
    await expect(calendar.locator(".trip-calendar-day-heading").last()).toContainText("30");
    await expect(calendar.getByRole("button", { name: "Следующие дни" })).toBeDisabled();
    await selectBrand(scale, "trip");
    await expect(calendar.getByRole("heading", { name: /Неделя 5/ })).toHaveCount(1);
    await capture("all");
    await calendar.getByLabel("Настройки календаря").click();
    await calendar.getByLabel("Перейти к дате").fill(last.date);
    await page.getByRole("navigation", { name: "Разделы поездки" }).getByRole("button", { name: "День", exact: true }).click();
    const program = page.getByRole("region", { name: "Программа дня" });
    const heading = program.getByRole("button", { name: /Прогулка по набережной/ });
    await expect(heading).toBeVisible();
    await capture("day");
    await heading.tap();
    const itemPanel = page.getByRole("dialog", { name: "Редактирование элемента" });
    await expect(itemPanel).toBeVisible();
    await page.setViewportSize({ width: 820, height: 1180 });
    await capture("item-panel");
    await itemPanel.getByRole("button", { name: "Закрыть", exact: true }).click();
    await page.getByRole("button", { name: "Команды поездки" }).click();
    await page.getByRole("button", { name: "Даты поездки", exact: true }).click();
    const datePanel = page.getByRole("dialog", { name: "Даты поездки" });
    await datePanel.getByLabel("Окончание поездки").fill("2026-10-04");
    await expect(datePanel).toContainText("Прогулка по набережной");
    const apply = datePanel.getByRole("button", { name: "Применить даты" });
    await expect(apply).toBeDisabled();
    await datePanel.getByRole("button", { name: "Отмена", exact: true }).click();
    await expect(heading).toBeVisible();
    await page.getByRole("button", { name: "Команды поездки" }).click();
    await page.getByRole("button", { name: "Даты поездки", exact: true }).click();
    await datePanel.getByLabel("Окончание поездки").fill("2026-10-04");
    await datePanel.getByRole("checkbox", { name: "Подтверждаю удаление" }).check();
    await apply.click();
    await expect.poll(async () => {
      const response = await page.request.get(`/api/trips/${trip.id}`);
      return response.ok() ? (await response.json()).end_date : "";
    }, { timeout: 20000 }).toBe("2026-10-04");
    const reopened = await (await page.request.get(`/api/trips/${trip.id}`)).json() as TripDocument;
    expect(reopened.items.some(item => item.id === timed.id)).toBe(false);
  });
});

test("v2 workspace keeps navigation and applied settings through reload", async ({ page }) => {
  const trip = await fixtureTrip(page);
  await page.goto(`/admin/trips/${trip.id}?section=calendar`);
  const nav = page.getByRole("navigation", { name: "Разделы поездки" });
  await expect(nav.getByRole("button", { name: "Календарь" })).toHaveAttribute("aria-pressed", "true");
  await nav.getByRole("button", { name: "День", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "Дни поездки" })).toBeVisible();
  await page.getByRole("button", { name: "Команды поездки" }).click();
  await page.getByRole("button", { name: "Настройки", exact: true }).click();
  const settings = page.getByRole("dialog", { name: "Параметры поездки" });
  await settings.getByLabel("Название поездки").fill("Синтетический маршрут v2");
  await settings.getByRole("button", { name: "Применить изменения" }).click();
  await expect(page.getByRole("button", { name: "Синтетический маршрут v2" })).toBeVisible();
  await expect.poll(async () => {
    const response = await page.request.get(`/api/trips/${trip.id}`);
    return response.ok() ? (await response.json()).internal_title : "";
  }, { timeout: 20000 }).toBe("Синтетический маршрут v2");
  await page.reload();
  await expect(page.getByRole("button", { name: "Синтетический маршрут v2" })).toBeVisible();
  await expect(nav.getByRole("button", { name: "День", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("main").getByRole("link", { name: "Поездки", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/trips$/);
});

test("v2 Back and Forward retain an unfinished form without altering browser history", async ({ page }) => {
  const trip = await fixtureTrip(page);
  await page.goto(`/admin/trips/${trip.id}?section=calendar`);
  const nav = page.getByRole("navigation", { name: "Разделы поездки" });
  await nav.getByRole("button", { name: "День", exact: true }).click();
  await page.getByRole("button", { name: "Команды поездки" }).click();
  await page.getByRole("button", { name: "Настройки", exact: true }).click();
  const settings = page.getByRole("dialog", { name: "Параметры поездки" });
  await settings.getByLabel("Название поездки").fill("Незавершённое название");
  await expect(page.getByTestId("draft-status")).toContainText("На устройстве");
  await page.goBack();
  await expect(nav.getByRole("button", { name: "Календарь" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Незавершённая форма сохранена на устройстве. Её можно восстановить ниже.")).toBeVisible();
  await page.goForward();
  await expect(nav.getByRole("button", { name: "День", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Восстановить форму" }).click();
  await expect(page.getByRole("dialog", { name: "Параметры поездки" }).getByLabel("Название поездки")).toHaveValue("Незавершённое название");
});

test("v2 restores an unfinished form after browser Back and reopening the trip", async ({ page }) => {
  const trip = await fixtureTrip(page);
  await page.goto("/admin/trips");
  await page.locator(`article.trip-row a[href="/admin/trips/${trip.id}"]`).click();
  await page.getByRole("button", { name: "Команды поездки" }).click();
  await page.getByRole("button", { name: "Настройки", exact: true }).click();
  const settings = page.getByRole("dialog", { name: "Параметры поездки" });
  await settings.getByLabel("Название поездки").fill("Незавершённое название");
  await expect(page.getByTestId("draft-status")).toContainText("На устройстве");

  await page.goBack();
  await expect(page).toHaveURL(/\/admin\/trips$/);
  await page.locator(`article.trip-row a[href="/admin/trips/${trip.id}"]`).click();
  await page.getByRole("button", { name: "Восстановить форму" }).click();
  await expect(page.getByRole("dialog", { name: "Параметры поездки" }).getByLabel("Название поездки"))
    .toHaveValue("Незавершённое название");
});

test("v2 keeps an unsaved form in memory and warns on unload when local storage fails", async ({ page }) => {
  await page.addInitScript(() => {
    IDBFactory.prototype.open = function () { throw new DOMException("Storage unavailable", "InvalidStateError"); };
  });
  const trip = await fixtureTrip(page);
  await page.goto("/admin/trips");
  await page.locator(`article.trip-row a[href="/admin/trips/${trip.id}"]`).click();
  const nav = page.getByRole("navigation", { name: "Разделы поездки" });
  await nav.getByRole("button", { name: "День", exact: true }).click();
  await page.getByRole("button", { name: "Команды поездки" }).click();
  await page.getByRole("button", { name: "Настройки", exact: true }).click();
  const settings = page.getByRole("dialog", { name: "Параметры поездки" });
  await settings.getByLabel("Название поездки").fill("Форма без локальной записи");
  await page.goBack();
  await expect(settings.getByRole("alert")).toContainText("Не удалось сохранить форму на устройстве");
  await expect(settings.getByLabel("Название поездки")).toHaveValue("Форма без локальной записи");
  await page.goBack();
  await expect(page).toHaveURL(/\/admin\/trips$/);
  expect(await unloadWouldWarn(page)).toBe(true);
  await page.locator(`article.trip-row a[href="/admin/trips/${trip.id}"]`).click();
  await expect(page).toHaveURL(new RegExp(`/admin/trips/${trip.id}$`));
  await page.getByRole("button", { name: "Восстановить форму" }).click();
  await expect(page.getByRole("dialog", { name: "Параметры поездки" }).getByLabel("Название поездки")).toHaveValue("Форма без локальной записи");
});

test("v2 waits for a delayed local form write before applying Back", async ({ page }) => {
  await page.addInitScript(() => {
    const descriptor = Object.getOwnPropertyDescriptor(IDBTransaction.prototype, "oncomplete")!;
    Object.defineProperty(IDBTransaction.prototype, "oncomplete", {
      ...descriptor,
      set(handler: ((event: Event) => void) | null) {
        const transaction = this as IDBTransaction;
        const delay = (window as Window & { delayDraftWrites?: boolean }).delayDraftWrites && transaction.mode === "readwrite";
        descriptor.set!.call(transaction, delay && handler ? (event: Event) => setTimeout(() => handler.call(transaction, event), 1000) : handler);
      },
    });
  });
  const trip = await fixtureTrip(page);
  await page.goto(`/admin/trips/${trip.id}?section=calendar`);
  const nav = page.getByRole("navigation", { name: "Разделы поездки" });
  await nav.getByRole("button", { name: "День", exact: true }).click();
  await page.getByRole("button", { name: "Команды поездки" }).click();
  await page.getByRole("button", { name: "Настройки", exact: true }).click();
  const settings = page.getByRole("dialog", { name: "Параметры поездки" });
  await page.evaluate(() => { (window as Window & { delayDraftWrites?: boolean }).delayDraftWrites = true; });
  await settings.getByLabel("Название поездки").fill("Ожидающая записи форма");
  await expect(page.getByTestId("draft-status")).toContainText("Запись на устройство");
  await page.goBack();
  await expect(settings).toBeVisible();
  await expect(settings).toBeHidden({ timeout: 10000 });
  await expect(nav.getByRole("button", { name: "Календарь" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Восстановить форму" }).click();
  await expect(page.getByRole("dialog", { name: "Параметры поездки" }).getByLabel("Название поездки")).toHaveValue("Ожидающая записи форма");
});

test("a client sees only published updates until their link is replaced or disabled", async ({ page, browser }) => {
  const trip = await fixtureTrip(page);
  const firstTitle = "Маршрут выходного дня";
  async function uploadPhoto(color: string, tripId = trip.id) {
    const encoded = await page.evaluate(value => {
      const canvas = document.createElement("canvas");
      canvas.width = 2; canvas.height = 2;
      const context = canvas.getContext("2d")!;
      context.fillStyle = value; context.fillRect(0, 0, 2, 2);
      return canvas.toDataURL("image/png").split(",")[1];
    }, color);
    const response = await page.request.post(`/api/trips/${tripId}/photos`, {
      headers: { ...apiHeaders, "Content-Type": "image/png" }, data: Buffer.from(encoded, "base64"),
    });
    expect(response.status()).toBe(201);
    return (await response.json()).id as string;
  }
  const photoA = await uploadPhoto("red");
  const photoB = await uploadPhoto("blue");
  const otherTrip = await fixtureTrip(page);
  const otherPhoto = await uploadPhoto("green", otherTrip.id);
  const item = { ...newItem("activity", trip.days[0], "RUB", trip.start_date), title: "Прогулка", start_time: "10:00", end_time: "11:00", unit_price: "91723", internal_note: "PRIVATE_E2E_ITEM" };
  const hotel = { ...newItem("hotel", trip.days[0], "RUB", trip.start_date), title: "Отель А", check_in_time: "15:00", check_out_time: "11:00" };
  const initial = await updateFixture(page, { ...trip, client_title: firstTitle, internal_note: "PRIVATE_E2E_NOTES", cover_photo_id: photoA, days: trip.days.map((day, index) => index ? day : { ...day, photo_id: photoA }), items: [item, hotel].map(value => ({ ...value, original_amount: "0", normalized_amount: "0", rate_used: "1" })) });
  await page.goto(`/admin/trips/${trip.id}?section=client`);
  await page.getByRole("button", { name: "Ссылка для клиента", exact: true }).click();
  await page.getByRole("button", { name: "Опубликовать" }).click();
  const address = page.getByRole("textbox", { name: "Ссылка для клиента", exact: true });
  await expect(address).not.toHaveValue("");
  const original = await address.inputValue();
  await page.reload();
  await page.getByRole("button", { name: "Ссылка для клиента", exact: true }).click();
  await expect(address).toHaveValue(original);

  const anonymous = await browser.newContext();
  try {
    const reader = await anonymous.newPage();
    const response = await reader.goto(original);
    await expect(reader.getByRole("heading", { name: firstTitle })).toBeVisible();
    expect(response?.headers()["cache-control"]).toContain("no-store");
    expect(response?.headers()["referrer-policy"]).toBe("no-referrer");
    expect(response?.headers()["x-robots-tag"]).toContain("noindex");
    expect(await reader.content()).not.toContain("PRIVATE_E2E_NOTES");
    const token = new URL(original).pathname.split("/").pop()!;
    const publicApi = new URL(`/api/public/trips/${token}`, original).href;
    const documentA = await (await reader.request.get(publicApi)).json();
    const revisionA = documentA.media_revision as string;
    expect(revisionA).toMatch(/^[0-9a-f-]{36}$/i);
    const photoUrl = `${publicApi}/photos/${photoA}?revision=${revisionA}`;
    expect((await reader.request.get(`${publicApi}/photos/${photoA}`)).status()).toBe(404);
    const photoAResponse = await reader.request.get(photoUrl);
    expect(photoAResponse.status()).toBe(200);
    const originalBytes = await photoAResponse.body();
    expect((await reader.request.get(`${publicApi}/photos/${photoB}?revision=${revisionA}`)).status()).toBe(404);
    expect((await reader.request.get(`${publicApi}/photos/${otherPhoto}?revision=${revisionA}`)).status()).toBe(404);
    expect((await reader.request.get(`${publicApi}/photos/upload-${"0".repeat(32)}?revision=${revisionA}`)).status()).toBe(404);
    const jsonA = await (await reader.request.get(publicApi)).text();
    for (const secret of ["PRIVATE_E2E_NOTES", "PRIVATE_E2E_ITEM", "91723"]) {
      expect(jsonA).not.toContain(secret);
      expect(await reader.content()).not.toContain(secret);
    }
    const updated = "Обновлённый маршрут";
    const changed = await updateFixture(page, { ...initial, client_title: updated, cover_photo_id: photoB, days: initial.days.map((day, index) => index ? day : { ...day, photo_id: photoB }), items: initial.items.map(value => value.id === hotel.id ? { ...value, title: "Отель Б" } : { ...value, unit_price: "81937" }) });
    const draftResponse = await page.request.get(`/api/trips/${trip.id}/public-preview?expected_version=${changed.version}`);
    expect(draftResponse.status()).toBe(200);
    expect((await draftResponse.json()).client_title).toBe(updated);
    await reader.reload();
    await expect(reader.getByRole("heading", { name: firstTitle })).toBeVisible();
    expect(await (await reader.request.get(publicApi)).text()).toContain("Отель А");
    expect(await (await reader.request.get(photoUrl)).body()).toEqual(originalBytes);
    expect((await reader.request.get(`${publicApi}/photos/${photoB}?revision=${revisionA}`)).status()).toBe(404);
    const stale = await page.request.post(`/api/trips/${trip.id}/public-link?expected_version=${initial.version}`, { headers: apiHeaders });
    expect(stale.status()).toBe(409);
    expect(await (await reader.request.get(photoUrl)).body()).toEqual(originalBytes);

    // Simulate a legacy incomplete schedule only on this isolated synthetic fixture.
    database("import json,sys; from sqlalchemy import update; from app.db import SessionLocal; from app.models import TripItem; p=json.load(sys.stdin); db=SessionLocal(); db.execute(update(TripItem).where(TripItem.trip_id==p['trip_id'],TripItem.id==p['item_id']).values(start_time=None)); db.commit(); db.close()", { trip_id: trip.id, item_id: item.id });
    const blocked = await page.request.post(`/api/trips/${trip.id}/public-link?expected_version=${changed.version}`, { headers: apiHeaders });
    expect(blocked.status()).toBe(422);
    expect((await blocked.json()).code).toBe("PUBLICATION_NOT_READY");
    expect(await (await reader.request.get(photoUrl)).body()).toEqual(originalBytes);
    await reader.reload();
    await expect(reader.getByRole("heading", { name: firstTitle })).toBeVisible();
    database("import json,sys; from datetime import time; from sqlalchemy import update; from app.db import SessionLocal; from app.models import TripItem; p=json.load(sys.stdin); db=SessionLocal(); db.execute(update(TripItem).where(TripItem.trip_id==p['trip_id'],TripItem.id==p['item_id']).values(start_time=time(10,0))); db.commit(); db.close()", { trip_id: trip.id, item_id: item.id });

    await page.getByRole("button", { name: "Заменить ссылку" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Заменить", exact: true }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Поездка изменилась. Вернитесь в редактор" })).toBeVisible();
    await expect(address).toHaveValue(original);
    await page.reload();
    await page.getByRole("button", { name: "Ссылка для клиента", exact: true }).click();
    const publication = page.waitForResponse(response => response.url().includes(`/api/trips/${trip.id}/public-link`) && response.request().method() === "POST");
    await page.getByRole("button", { name: "Обновить публикацию" }).click();
    expect((await publication).status()).toBe(200);
    await reader.reload();
    await expect(reader.getByRole("heading", { name: updated })).toBeVisible();
    expect(await (await reader.request.get(publicApi)).text()).toContain("Отель Б");
    expect((await reader.request.get(photoUrl)).status()).toBe(404);
    const revisionB = (await (await reader.request.get(publicApi)).json()).media_revision as string;
    expect(revisionB).not.toBe(revisionA);
    expect((await reader.request.get(`${publicApi}/photos/${photoB}?revision=${revisionA}`)).status()).toBe(404);
    const newPhoto = await reader.request.get(`${publicApi}/photos/${photoB}?revision=${revisionB}`);
    expect(newPhoto.status()).toBe(200);
    expect(await newPhoto.body()).not.toEqual(originalBytes);
    await page.getByRole("button", { name: "Заменить ссылку" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Заменить", exact: true }).click();
    await expect(address).not.toHaveValue(original);
    await reader.reload();
    await expect(reader.getByRole("heading", { name: "Программа недоступна" })).toBeVisible();
    expect((await reader.request.get(`${publicApi}/photos/${photoB}?revision=${revisionB}`)).status()).toBe(404);
    await reader.goto(await address.inputValue());
    await expect(reader.getByRole("heading", { name: updated })).toBeVisible();
    const replacementApi = new URL(`/api/public/trips/${new URL(await address.inputValue()).pathname.split("/").pop()}`, original).href;
    await page.getByRole("button", { name: "Отключить ссылку" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Отключить", exact: true }).click();
    await expect(page.getByRole("button", { name: "Опубликовать" })).toBeVisible();
    await reader.reload();
    await expect(reader.getByRole("heading", { name: "Программа недоступна" })).toBeVisible();
    expect((await reader.request.get(`${replacementApi}/photos/${photoB}?revision=${revisionB}`)).status()).toBe(404);
  } finally {
    await anonymous.close();
  }
});

test("calendar creates a timed event and closes its editor by clicking outside", async ({ page }) => {
  const trip = await fixtureTrip(page);
  await page.goto(`/admin/trips/${trip.id}`);
  await page.locator(".trip-calendar-scroll").evaluate(element => element.scrollIntoView({ block: "start" }));
  const firstDay = page.locator(".trip-calendar-day").first();
  await page.locator(".trip-calendar-scroll").evaluate(element => { element.scrollTop = 7 * (element.querySelector<HTMLElement>(".trip-calendar-day")!.offsetHeight / 24); });
  const box = await firstDay.boundingBox();
  expect(box).not.toBeNull();
  const x = box!.x + Math.min(box!.width / 2, 35);
  const hourHeight = box!.height / 24;
  // Drag across the quarter-hour cells from 09:00 through 09:45.
  await page.mouse.move(x, box!.y + hourHeight * 9.125);
  await page.mouse.down();
  await page.mouse.move(x, box!.y + hourHeight * 9.875, { steps: 6 });
  await page.mouse.up();

  const panel = page.getByRole("dialog");
  await expect(panel.getByRole("combobox", { name: "Тип события" }).locator("..").locator("select")).toHaveValue("");
  await expect(panel.getByRole("button", { name: "Сохранить", exact: true })).toBeDisabled();
  await selectBrand(panel.getByRole("combobox", { name: "Тип события", exact: true }), "flight");
  await selectBrand(panel.getByRole("combobox", { name: "Подкатегория", exact: true }), "none");
  await expect(panel.getByLabel("Местное время").first()).toHaveValue("09:00");
  await expect(panel.getByLabel("Местное время").last()).toHaveValue("10:00");
  await panel.getByLabel("Название события").fill("Рейс из календаря");
  await panel.getByRole("tab", { name: "Описание" }).click();
  await panel.getByText("Описание для клиента", { exact: true }).click();
  await panel.getByLabel("Описание события").fill("Вылет утром");
  await panel.getByRole("tab", { name: "Основное" }).click();
  await panel.getByText("Билеты и ссылки", { exact: true }).click();
  await panel.getByText("Добавить ссылку", { exact: true }).click();
  await panel.getByRole("button", { name: "Добавить: Сайт авиакомпании" }).click();
  await panel.getByRole("textbox", { name: "Сайт авиакомпании", exact: true }).fill("https://example.com/ticket");
  await panel.getByRole("tab", { name: "Стоимость" }).click();
  await panel.getByLabel("Цена билета").fill("100");
  await panel.getByRole("button", { name: "Сохранить", exact: true }).click();
  await saved(page);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const persisted = await (await page.request.get(`/api/trips/${trip.id}`)).json() as TripDocument;
  expect(persisted.items.find(item => item.title === "Рейс из календаря")).toMatchObject({
    type: "flight", start_time: "09:00:00", end_time: "10:00:00",
    description: "Вылет утром", external_url: "https://example.com/ticket",
  });

  // V2 permits moving simple events by drag; flights are edited through their form.
  await page.getByRole("navigation", { name: "Разделы поездки" }).getByRole("button", { name: "День", exact: true }).click();
  await page.getByRole("region", { name: "Добавить в маршрут" }).getByRole("button", { name: "Впечатления" }).click();
  await panel.getByLabel("Название события").fill("Событие для переноса");
  await panel.getByRole("tab", { name: "Расписание" }).click();
  await panel.getByLabel("Местное время").first().fill("11:00");
  await panel.getByLabel("Местное время").last().fill("12:00");
  await panel.getByRole("button", { name: "Сохранить", exact: true }).click();
  await saved(page);
  await page.getByRole("navigation", { name: "Разделы поездки" }).getByRole("button", { name: "Календарь", exact: true }).click();
  const event = page.getByRole("button", { name: /Открыть.*Событие для переноса/ });
  await event.scrollIntoViewIfNeeded();
  const eventBox = await event.boundingBox();
  expect(eventBox).not.toBeNull();
  await page.mouse.move(eventBox!.x + eventBox!.width / 2, eventBox!.y + eventBox!.height / 2);
  await page.mouse.down();
  await page.mouse.move(eventBox!.x + eventBox!.width / 2, eventBox!.y + eventBox!.height / 2 + hourHeight * 2, { steps: 6 });
  await expect(page.getByRole("status", { name: /Новое положение/ })).toBeVisible();
  await page.mouse.up();
  await expect.poll(async () => {
    const current = await (await page.request.get(`/api/trips/${trip.id}`)).json() as TripDocument;
    return current.items.find(item => item.title === "Событие для переноса")?.start_time;
  }).toBe("13:00:00");

  await page.getByRole("button", { name: /Открыть перелёт Рейс из календаря/ }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.locator(".modal-overlay").click({ position: { x: 20, y: 300 } });
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("airport blocks keep a changed boundary after reload, follow the flight, and disappear on deletion", async ({ page }) => {
  let trip = await fixtureTrip(page);
  const input = tripInput(trip);
  input.items = [{ ...newItem("flight", trip.days[1], "RUB", trip.start_date), title: "Рейс с пересадкой", start_time: "01:00", end_time: "03:00", unit_price: "100" }];
  const response = await page.request.put(`/api/trips/${trip.id}`, { headers: apiHeaders, data: { ...input, version: trip.version } });
  expect(response.ok(), await response.text()).toBe(true);
  trip = await response.json() as TripDocument;
  await page.goto(`/admin/trips/${trip.id}`);
  const calendar = page.getByRole("region", { name: "Календарь поездки" });
  const firstDay = calendar.locator('.trip-calendar-day[data-date="2026-10-01"]');
  const thirdDay = calendar.locator('.trip-calendar-day[data-date="2026-10-03"]');
  const originalCost = trip.calculation.cost_total;
  await expect(firstDay.getByRole("button", { name: /Настроить приезд в аэропорт/ })).toContainText("22:00–24:00");
  await firstDay.getByRole("button", { name: /Настроить приезд в аэропорт/ }).click();
  const panel = page.getByRole("dialog");
  await expect(panel.getByLabel("Дата приезда")).toHaveValue("2026-10-01");
  await panel.getByLabel("Время приезда").fill("23:30");
  await panel.getByRole("button", { name: "Сохранить время" }).click();
  await expect(panel).toHaveCount(0);
  await expect.poll(async () => (await (await page.request.get(`/api/trips/${trip.id}`)).json() as TripDocument).items[0].airport_before_minutes).toBe(90);
  expect((await (await page.request.get(`/api/trips/${trip.id}`)).json() as TripDocument).calculation.cost_total).toBe(originalCost);

  await page.reload();
  await expect(firstDay.getByRole("button", { name: /Настроить приезд в аэропорт/ })).toContainText("23:30–24:00");
  await calendar.getByRole("button", { name: /Открыть перелёт Рейс с пересадкой/ }).click();
  await panel.locator("summary").getByText("Расписание", { exact: true }).click();
  await expect(panel.getByLabel("До вылета в аэропорту, минут")).toHaveValue("90");
  await selectBrand(panel.getByRole("combobox", { name: "Дата начала", exact: true }), trip.days[2].id);
  await panel.getByLabel("Местное время").first().fill("02:00");
  await panel.getByLabel("Местное время").last().fill("04:00");
  await panel.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(panel).toHaveCount(0);
  await expect(thirdDay.getByRole("button", { name: /Настроить приезд в аэропорт/ })).toContainText("00:30–02:00");
  await expect(thirdDay.getByRole("button", { name: /Настроить выход из аэропорта/ })).toContainText("04:00–05:00");
  await expect.poll(async () => (await (await page.request.get(`/api/trips/${trip.id}`)).json() as TripDocument).items[0].day_id).toBe(trip.days[2].id);
  await thirdDay.getByRole("button", { name: /Настроить выход из аэропорта/ }).click();
  await panel.getByLabel("Время окончания выхода").fill("04:00");
  await panel.getByRole("button", { name: "Сохранить время" }).click();
  await expect(panel).toHaveCount(0);
  await expect(thirdDay.getByRole("button", { name: /Настроить выход из аэропорта/ })).toHaveCount(0);
  await expect.poll(async () => (await (await page.request.get(`/api/trips/${trip.id}`)).json() as TripDocument).items[0].airport_after_minutes).toBe(0);
  expect((await (await page.request.get(`/api/trips/${trip.id}`)).json() as TripDocument).calculation.cost_total).toBe(originalCost);

  await thirdDay.getByRole("button", { name: /Открыть перелёт Рейс с пересадкой/ }).click();
  await panel.getByRole("button", { name: "Удалить элемент" }).click();
  await page.getByRole("dialog", { name: "Удалить элемент?" }).getByRole("button", { name: "Удалить элемент" }).click();
  await expect.poll(async () => (await (await page.request.get(`/api/trips/${trip.id}`)).json() as TripDocument).items.length).toBe(0);
  await expect(calendar.getByRole("button", { name: /Настроить .* аэропорта/ })).toHaveCount(0);
});

test("multi-day cost remains single in the trip total after reopen and participant changes", async ({ page }) => {
  let trip = await fixtureTrip(page);
  const input = tripInput(trip);
  input.participants = 5;
  input.items = [{ ...newItem("insurance", trip.days[0], "RUB", trip.start_date), unit_price: "1.00", quantity: "2", duration_days: 3 }];
  const response = await page.request.put(`/api/trips/${trip.id}`, { headers: apiHeaders, data: { ...input, version: trip.version } });
  expect(response.ok()).toBe(true);
  trip = await response.json() as TripDocument;
  expect(trip.calculation.cost_total).toBe("30.00");
  await page.goto(`/admin/trips/${trip.id}?section=budget`);
  const total = page.getByText("Себестоимость группы", { exact: true }).locator("..").locator("strong");
  await expect(total).toHaveText("30,00 RUB");
  await expect(page.getByRole("region", { name: "Дополнительные расходы" }).locator(".unscheduled-item")).toContainText("Страховка");
  await page.reload();
  await expect(total).toHaveText("30,00 RUB");
  await page.getByRole("button", { name: "Команды поездки" }).click();
  await page.getByRole("button", { name: "Настройки", exact: true }).click();
  await page.getByRole("dialog").getByLabel("Участники", { exact: true }).fill("9");
  await page.getByRole("dialog").getByRole("button", { name: "Применить изменения" }).click();
  await saved(page);
  await expect(total).toHaveText("54,00 RUB");
  const persisted = await (await page.request.get(`/api/trips/${trip.id}`)).json() as TripDocument;
  expect(persisted.calculation.days.map(day => day.total)).toEqual(["18.00", "18.00", "18.00", "0.00", "0.00"]);
});

test("day form protects entered notes and clears the warning on cancel or saved submit", async ({ page }) => {
  const trip = await fixtureTrip(page);
  await page.goto(`/admin/trips/${trip.id}?section=day&day=${trip.days[0].id}`);
  await expect(page.getByRole("button", { name: "Проверка сохранения", exact: true })).toBeVisible();
  expect(await unloadWouldWarn(page)).toBe(false);
  await page.getByRole("button", { name: "Детали дня" }).click();
  const modal = page.getByRole("dialog");
  expect(await unloadWouldWarn(page)).toBe(false);
  await modal.getByLabel("Описание для клиента").fill("Заполненная заметка дня");
  await expect.poll(() => unloadWouldWarn(page)).toBe(true);
  await modal.getByRole("button", { name: "Отмена", exact: true }).click();
  await expect.poll(() => unloadWouldWarn(page)).toBe(false);
  await page.getByRole("button", { name: "Детали дня" }).click();
  await page.getByRole("dialog").getByLabel("Описание для клиента").fill("Сохранённая заметка дня");
  await page.getByRole("dialog").getByRole("button", { name: "Сохранить день" }).click();
  await saved(page);
  expect(await unloadWouldWarn(page)).toBe(false);
});

test("day to settings keeps the current trip version", async ({ page }) => {
  const trip = await fixtureTrip(page);
  await page.goto(`/admin/trips/${trip.id}?section=day&day=${trip.days[0].id}`);
  await page.getByRole("button", { name: "Детали дня" }).click();
  await page.getByRole("dialog").getByLabel("Описание для клиента").fill("Сохранённая заметка Builder");
  await page.getByRole("dialog").getByRole("button", { name: "Сохранить день" }).click();
  await saved(page);
  await page.getByRole("navigation", { name: "Разделы поездки" }).getByRole("button", { name: "Календарь" }).click();
  await page.getByRole("button", { name: "Команды поездки" }).click();
  await page.getByRole("button", { name: "Настройки", exact: true }).click();
  const settings = page.getByRole("dialog");
  await settings.getByLabel("Участники", { exact: true }).fill("6");
  await settings.getByRole("button", { name: "Применить изменения" }).click();
  await saved(page);
  const persisted = await (await page.request.get(`/api/trips/${trip.id}`)).json() as TripDocument;
  expect(persisted.participants).toBe(6);
  expect(persisted.days[0].client_note).toBe("Сохранённая заметка Builder");
});

test("trip settings protect unsaved edits and clear the warning after cancel or save", async ({ page }) => {
  const trip = await fixtureTrip(page);
  await page.goto(`/admin/trips/${trip.id}`);
  await expect(page.getByRole("button", { name: "Проверка сохранения", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Команды поездки" }).click();
  await page.getByRole("button", { name: "Настройки", exact: true }).click();
  let modal = page.getByRole("dialog");
  expect(await unloadWouldWarn(page)).toBe(false);
  await modal.getByLabel("Название поездки", { exact: true }).fill("Несохранённое название");
  await expect.poll(() => unloadWouldWarn(page)).toBe(true);
  await modal.getByRole("button", { name: "Отмена", exact: true }).click();
  await expect.poll(() => unloadWouldWarn(page)).toBe(false);
  await page.getByRole("button", { name: "Команды поездки" }).click();
  await page.getByRole("button", { name: "Настройки", exact: true }).click();
  modal = page.getByRole("dialog");
  await modal.getByLabel("Название поездки", { exact: true }).fill("Сохранённое название");
  await modal.getByRole("button", { name: "Применить изменения" }).click();
  await saved(page);
  expect(await unloadWouldWarn(page)).toBe(false);
  await expect(page.getByRole("button", { name: "Сохранённое название", exact: true })).toBeVisible();
});

test("rate form protects local changes and clears the warning after cancel or save", async ({ page }) => {
  let trip = await fixtureTrip(page);
  trip.rates = [{ currency: "EUR", rate: "96" }];
  trip = await updateFixture(page, trip);
  await page.goto(`/admin/trips/${trip.id}?section=budget`);
  await expect(page.getByRole("button", { name: "Проверка сохранения", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Валюты и курсы" }).click();
  let modal = page.getByRole("dialog");
  expect(await unloadWouldWarn(page)).toBe(false);
  await modal.getByLabel("1 EUR в RUB").fill("97");
  await expect.poll(() => unloadWouldWarn(page)).toBe(true);
  await modal.getByRole("button", { name: "Отмена", exact: true }).click();
  await expect.poll(() => unloadWouldWarn(page)).toBe(false);
  await page.getByRole("button", { name: "Валюты и курсы" }).click();
  modal = page.getByRole("dialog");
  await expect(modal.getByLabel("1 EUR в RUB")).toHaveValue(/^96(?:\.0+)?$/);
  await modal.getByLabel("1 EUR в RUB").fill("97");
  await modal.getByRole("button", { name: "Применить курсы" }).click();
  await saved(page);
  expect(await unloadWouldWarn(page)).toBe(false);
});

test("unused rate can be removed while a currency used by an item remains required", async ({ page }) => {
  let trip = await fixtureTrip(page);
  trip.rates = [{ currency: "EUR", rate: "96" }];
  trip = await updateFixture(page, trip);
  await page.goto(`/admin/trips/${trip.id}?section=budget`);
  await page.getByRole("button", { name: "Валюты и курсы" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Удалить курс EUR" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Применить курсы" }).click();
  await saved(page);
  let response = await page.request.get(`/api/trips/${trip.id}`);
  trip = await response.json() as TripDocument;
  expect(trip.rates.some(rate => rate.currency === "EUR")).toBe(false);
  trip.rates = [{ currency: "EUR", rate: "96" }];
  trip.items = [{ ...newItem("other", trip.days[0], "EUR", trip.start_date), unit_price: "10", original_amount: "10.00", normalized_amount: "960.00", rate_used: "96" }];
  await updateFixture(page, trip);
  await page.reload();
  await page.getByRole("button", { name: "Валюты и курсы" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Удалить курс EUR" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Применить курсы" }).click();
  await expect(page.getByRole("dialog")).toContainText("Нужен курс EUR");
  response = await page.request.get(`/api/trips/${trip.id}`);
  trip = await response.json() as TripDocument;
  expect(trip.rates.some(rate => rate.currency === "EUR")).toBe(true);
});

test("new trip form warns on unsaved input and creates without a false leave warning", async ({ page }) => {
  await page.context().addCookies(authCookies);
  await page.goto("/admin/trips/new");
  const title = page.getByLabel("Название поездки", { exact: true });
  expect(await unloadWouldWarn(page)).toBe(false);
  await title.fill("Новая поездка с данными");
  await expect.poll(() => unloadWouldWarn(page)).toBe(true);
  const dialogs: string[] = [];
  page.on("dialog", async dialog => { dialogs.push(dialog.type()); await dialog.dismiss(); });
  await page.getByRole("link", { name: "Все поездки" }).click();
  await expect(page).toHaveURL(/\/admin\/trips\/new$/);
  expect(dialogs).toEqual(["confirm"]);
  await title.fill("");
  await expect.poll(() => unloadWouldWarn(page)).toBe(false);
  await title.fill("Сохранённая новая поездка");
  await page.getByRole("button", { name: "Создать поездку", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/trips\/[0-9a-f-]+\?section=calendar$/);
  await expect(page.getByRole("navigation", { name: "Разделы поездки" }).getByRole("button", { name: "Календарь" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Сохранённая новая поездка" })).toBeVisible();
  await page.getByRole("navigation", { name: "Разделы поездки" }).getByRole("button", { name: "День", exact: true }).click();
  await expect(page).toHaveURL(/section=day/);
  await page.getByRole("button", { name: "Сохранённая новая поездка" }).click();
  await expect(page.getByRole("dialog", { name: "Параметры поездки" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Сохранённая новая поездка" })).toBeFocused();
  expect(dialogs).toEqual(["confirm"]);
  expect(await unloadWouldWarn(page)).toBe(false);
  await page.getByRole("main").getByRole("link", { name: "Поездки", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/trips$/);
  await expect(page.locator(".trip-row").filter({ hasText: "Сохранённая новая поездка" })).toBeVisible();
});

test("cancelled logout keeps a filled new trip and the admin session", async ({ page }) => {
  await page.context().addCookies(authCookies);
  await page.goto("/admin/trips/new");
  await page.getByLabel("Название поездки", { exact: true }).fill("Не потерять перед выходом");
  const dialogs: string[] = [];
  page.on("dialog", async dialog => { dialogs.push(dialog.type()); await dialog.dismiss(); });
  await page.getByRole("button", { name: "Выйти" }).click();
  await expect(page).toHaveURL(/\/admin\/trips\/new$/);
  await expect(page.getByLabel("Название поездки", { exact: true })).toHaveValue("Не потерять перед выходом");
  expect(dialogs).toEqual(["confirm"]);
  const me = await page.request.get("/api/auth/me");
  expect(me.status()).toBe(200);
});

test("unchanged item does not warn; edits warn until reverted, cancelled or saved", async ({ page }) => {
  let trip = await fixtureTrip(page);
  trip.items = [{ ...newItem("other", trip.days[0], "RUB", trip.start_date), title: "Проверка элемента", original_amount: "0.00", normalized_amount: "0.00", rate_used: "1" }];
  trip = await updateFixture(page, trip);
  await page.goto(`/admin/trips/${trip.id}`);
  await page.locator(".unscheduled-section").getByRole("button", { name: /Проверка элемента/ }).click();
  let modal = page.getByRole("dialog");
  expect(await unloadWouldWarn(page)).toBe(false);
  await modal.getByText("Маршрут", { exact: true }).click();
  await modal.getByLabel("Название события").fill("Другое название");
  await expect.poll(() => unloadWouldWarn(page)).toBe(true);
  await modal.getByLabel("Название события").fill("Проверка элемента");
  await expect.poll(() => unloadWouldWarn(page)).toBe(false);
  await modal.getByLabel("Название события").fill("Ещё одна правка");
  await modal.getByRole("button", { name: "Отмена", exact: true }).click();
  await page.getByRole("dialog", { name: "Закрыть без сохранения?" }).getByRole("button", { name: "Не сохранять", exact: true }).click();
  await expect.poll(() => unloadWouldWarn(page)).toBe(false);
  await page.locator(".unscheduled-section").getByRole("button", { name: /Проверка элемента/ }).click();
  modal = page.getByRole("dialog");
  await modal.getByText("Маршрут", { exact: true }).click();
  await modal.getByLabel("Название события").fill("Сохранённый элемент");
  await modal.getByRole("button", { name: "Сохранить", exact: true }).click();
  await saved(page);
  expect(await unloadWouldWarn(page)).toBe(false);
  await expect(page.locator(".unscheduled-section").getByRole("button", { name: /Сохранённый элемент/ })).toBeVisible();
});

test("saved finances display the server calculation even when the local estimate disagrees", async ({ page }) => {
  let trip = await fixtureTrip(page);
  trip.items = [{ ...newItem("other", trip.days[0], "RUB", trip.start_date), title: "Проверка суммы", unit_price: "100", original_amount: "100.00", normalized_amount: "100.00", rate_used: "1" }];
  trip = await updateFixture(page, trip);
  await page.goto(`/admin/trips/${trip.id}?section=budget`);
  const budget = page.getByRole("region", { name: "Бюджет поездки" });
  const cost = budget.getByText("Себестоимость группы", { exact: true }).locator("..").locator("strong");
  const price = budget.getByText("Цена продажи группы", { exact: true }).locator("..").locator("strong");
  await expect(cost).toHaveText("100,00 RUB");
  // A future server pricing change must still remain authoritative after save.
  await page.route(`**/api/trips/${trip.id}?*`, async route => {
    const response = await route.fetch();
    const document = await response.json() as TripDocument;
    const calculation = document.calculation;
    calculation.cost_total = "777.00";
    calculation.cost_per_person = "388.50";
    calculation.client_price = "999.00";
    calculation.profit = "222.00";
    calculation.actual_margin_percent = "22.2222";
    calculation.by_type.other = "777.00";
    calculation.days[0].total = "777.00";
    calculation.days[0].groups.other = "777.00";
    calculation.items[0].normalized_amount = "777.00";
    await route.fulfill({ response, json: document });
  });
  await page.getByLabel("Наценка, %", { exact: true }).fill("10");
  await expect(price).toHaveText("110,00 RUB");
  await saved(page);
  await expect(cost).toHaveText("777,00 RUB");
  await expect(price).toHaveText("999,00 RUB");
  await expect(budget.getByRole("button", { name: /Проверка суммы/ })).toContainText("777,00 RUB");
  await expect(page.getByRole("alert").filter({ hasText: "Предварительный расчёт отличается от сервера" })).toContainText("Показана серверная смета");
});

async function changeEndDate(page: Page, end: string) {
  await page.getByRole("button", { name: "Команды поездки" }).click();
  await page.getByRole("button", { name: "Даты поездки", exact: true }).click();
  const modal = page.getByRole("dialog");
  await modal.getByLabel("Окончание поездки", { exact: true }).fill(end);
}

test("date shrink lists the removed days and cancel retains their contents", async ({ page }) => {
  let trip = await fixtureTrip(page);
  trip.days[3].client_note = "Не потерять четвёртый день";
  trip.days[4].client_note = "Не потерять пятый день";
  trip = await updateFixture(page, trip);
  await page.goto(`/admin/trips/${trip.id}`);
  await changeEndDate(page, "2026-10-03");
  const modal = page.getByRole("dialog", { name: "Даты поездки" });
  await expect(modal.getByRole("listitem").filter({ hasText: "4 окт" })).toBeVisible();
  await expect(modal.getByRole("listitem").filter({ hasText: "5 окт" })).toBeVisible();
  await modal.getByRole("button", { name: "Отмена", exact: true }).click();
  await page.goto(`/admin/trips/${trip.id}?section=day&day=${trip.days[4].id}`);
  await page.getByRole("button", { name: "Детали дня" }).click();
  await expect(page.getByRole("dialog").getByLabel("Описание для клиента")).toHaveValue("Не потерять пятый день");
  await page.getByRole("dialog").getByRole("button", { name: "Отмена" }).click();
  await page.getByRole("navigation", { name: "Дни поездки" }).getByRole("button").nth(3).click();
  await page.getByRole("button", { name: "Детали дня" }).click();
  await expect(page.getByRole("dialog").getByLabel("Описание для клиента")).toHaveValue("Не потерять четвёртый день");
});

test("hotel date shrink can be cancelled or confirmed without losing other edits", async ({ page }) => {
  let trip = await fixtureTrip(page);
  trip.items = [{ ...newItem("hotel", trip.days[0], "RUB", trip.start_date), check_out: "2026-10-05", unit_price: "100", original_amount: "400.00", normalized_amount: "400.00", rate_used: "1" }];
  trip = await updateFixture(page, trip);
  await page.goto(`/admin/trips/${trip.id}`);
  await page.getByRole("button", { name: "Команды поездки" }).click();
  await page.getByRole("button", { name: "Настройки", exact: true }).click();
  const modal = page.getByRole("dialog");
  await modal.getByLabel("Название поездки", { exact: true }).fill("Сохранить новое название");
  await modal.getByRole("button", { name: "Применить изменения" }).click();
  await saved(page);
  await changeEndDate(page, "2026-10-03");
  const confirmation = page.getByRole("dialog", { name: "Даты поездки" });
  await expect(confirmation.getByRole("listitem").filter({ hasText: "4 окт" })).toBeVisible();
  await confirmation.getByRole("button", { name: "Отмена", exact: true }).click();
  await saved(page);
  await page.reload();
  await expect(page.getByRole("button", { name: "Сохранить новое название", exact: true })).toBeVisible();
  let current = await (await page.request.get(`/api/trips/${trip.id}`)).json() as TripDocument;
  expect(current.days).toHaveLength(5);
  expect(current.calculation.cost_total).toBe("400.00");
  await page.getByRole("button", { name: /Открыть отель Проживание/ }).click();
  await page.getByRole("dialog").locator("summary").getByText("Расписание", { exact: true }).click();
  await expect(page.getByRole("dialog").getByRole("group", { name: "Выезд" }).getByLabel("Дата", { exact: true })).toHaveValue("2026-10-05");
  await page.getByRole("dialog").getByRole("button", { name: "Отмена", exact: true }).click();
  await page.getByRole("button", { name: "Команды поездки" }).click();
  await page.getByRole("button", { name: "Настройки", exact: true }).click();
  await page.getByRole("dialog").getByLabel("Название поездки", { exact: true }).fill("Название после сокращения");
  await page.getByRole("dialog").getByRole("button", { name: "Применить изменения" }).click();
  await saved(page);
  await changeEndDate(page, "2026-10-03");
  await expect(confirmation.getByRole("listitem").filter({ hasText: "4 окт" })).toBeVisible();
  await confirmation.getByLabel("Подтверждаю удаление").check();
  await confirmation.getByRole("button", { name: "Применить даты" }).click();
  await saved(page);
  await page.reload();
  await expect(page.getByRole("button", { name: "Название после сокращения", exact: true })).toBeVisible();
  current = await (await page.request.get(`/api/trips/${trip.id}`)).json() as TripDocument;
  expect(current.days).toHaveLength(3);
  expect(current.calculation.cost_total).toBe("0.00");
  const persisted = await (await page.request.get(`/api/trips/${trip.id}`)).json() as TripDocument;
  expect(persisted.end_date).toBe("2026-10-03");
  expect(persisted.internal_title).toBe("Название после сокращения");
  expect(persisted.items).toHaveLength(0);
});

test.describe("durable drafts", () => {
  test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true });

  async function capture(page: Page, state: "indicator" | "conflict") {
    const dir = process.env.PLAYWRIGHT_DRAFT_SCREENSHOTS;
    if (!dir) return;
    for (const viewport of [{ width: 1180, height: 820 }, { width: 820, height: 1180 }]) {
      await page.setViewportSize(viewport);
      await page.screenshot({ path: join(dir, `${state}-${viewport.width}.png`), animations: "disabled" });
    }
  }

  test("offline edits reconnect and restore an unapplied form separately", async ({ page, context }) => {
    const trip = await fixtureTrip(page);
    await page.goto(`/admin/trips/${trip.id}?section=budget`);
    const indicator = page.getByTestId("draft-status");
    await expect(indicator).toContainText("На сервере");
    await context.setOffline(true);
    try {
      await page.getByLabel("Наценка, %", { exact: true }).fill("11");
      await page.getByRole("navigation", { name: "Разделы поездки" }).getByRole("button", { name: "День", exact: true }).click();
      await page.getByRole("button", { name: "Детали дня" }).click();
      const panel = page.getByRole("dialog");
      await panel.getByLabel("Описание для клиента").fill("Утро у моря");
      await panel.getByRole("button", { name: "Сохранить день" }).click();
      await page.getByRole("navigation", { name: "Разделы поездки" }).getByRole("button", { name: "Бюджет", exact: true }).click();
      const percent = page.getByLabel("Наценка, %", { exact: true });
      await expect(percent).toHaveValue("11");
      await percent.fill("21");
      await percent.fill("31");
      await expect(indicator).toContainText("На устройстве");
      await expect(indicator).not.toContainText("На сервере");
      await indicator.scrollIntoViewIfNeeded();
      await capture(page, "indicator");
      await page.getByRole("button", { name: "Команды поездки" }).click();
      await page.getByRole("button", { name: "Настройки", exact: true }).click();
      await panel.getByLabel("Название поездки", { exact: true }).fill("Ещё не применено");
      await expect(page.locator('header[data-trip-workspace] [role="status"]')).toHaveText("Есть незавершённые изменения в форме");
      await expect(indicator).toContainText("На устройстве");
      await expect(indicator).not.toContainText("На сервере");
    } finally { await context.setOffline(false); }
    await expect(indicator).toContainText("На сервере", { timeout: 15000 });
    const persisted = await (await page.request.get(`/api/trips/${trip.id}`)).json() as TripDocument;
    expect(persisted.pricing_percent).toMatch(/^31(?:\.0+)?$/);
    expect(persisted.days[0].client_note).toBe("Утро у моря");
    expect(persisted.internal_title).toBe(trip.internal_title);
    page.on("dialog", dialog => dialog.accept());
    await page.reload();
    await page.getByRole("button", { name: "Восстановить форму" }).click();
    await expect(page.getByRole("dialog").getByLabel("Название поездки", { exact: true })).toHaveValue("Ещё не применено");
    await page.getByRole("dialog").getByRole("button", { name: "Отмена" }).click();
    await expect(indicator).toContainText("На устройстве");
    await page.reload();
    await expect(indicator).toContainText("На сервере");
    await expect(page.getByRole("button", { name: "Восстановить форму" })).toHaveCount(0);
  });

  test("offline close before sending preserves C after a fresh authenticated entry", async ({ page, context }) => {
    const trip = await fixtureTrip(page);
    await page.goto(`/admin/trips/${trip.id}?section=budget`);
    await expect(page.getByTestId("draft-status")).toContainText("На сервере");
    await context.setOffline(true);
    try {
      const percent = page.getByLabel("Наценка, %", { exact: true });
      for (const value of ["10", "20", "30"]) await percent.fill(value);
      await expect(page.getByTestId("draft-status")).toContainText("На устройстве");
      await expect(page.getByTestId("draft-status")).not.toContainText("На сервере");
      await page.close();
    } finally { await context.setOffline(false); }
    const reopened = await context.newPage();
    expect((await (await reopened.request.get(`/api/trips/${trip.id}`)).json()).version).toBe(trip.version);
    await context.clearCookies();
    await reopened.goto(`/admin/trips/${trip.id}?section=budget`);
    await expect(reopened).toHaveURL(/\/admin\/login/);
    await reopened.getByLabel("Логин", { exact: true }).fill(login);
    await reopened.getByLabel("Пароль", { exact: true }).fill(password);
    await reopened.getByRole("button", { name: "Войти в кабинет" }).click();
    await expect(reopened.getByTestId("draft-status")).toContainText("На устройстве");
    await expect(reopened.getByLabel("Наценка, %", { exact: true })).toHaveValue(/^30(?:\.0+)?$/);
    await saved(reopened);
    await reopened.reload();
    await expect(reopened.getByLabel("Наценка, %", { exact: true })).toHaveValue(/^30(?:\.0+)?$/);
    const persisted = await (await reopened.request.get(`/api/trips/${trip.id}`)).json() as TripDocument;
    expect(persisted.pricing_percent).toMatch(/^30(?:\.0+)?$/);
    expect(persisted.version).toBe(trip.version + 1);
  });

  test("version conflict keeps independent edits and allows choosing the local fare", async ({ page }) => {
    const trip = await fixtureTrip(page);
    const flight = { ...newItem("flight", trip.days[0], "RUB", trip.start_date), title: "Рейс", unit_price: "100", start_time: "10:00", end_time: "12:00" };
    const response = await page.request.put(`/api/trips/${trip.id}`, { headers: apiHeaders, data: { ...tripInput(trip), version: trip.version, items: [flight] } });
    expect(response.ok()).toBe(true);
    const base = await response.json() as TripDocument;
    await page.goto(`/admin/trips/${trip.id}`);
    await page.getByRole("button", { name: /Открыть перелёт Рейс/ }).click();
    const form = page.getByRole("dialog");
    await form.locator("strong", { hasText: /^Стоимость$/ }).click();
    await form.getByLabel("Цена билета").fill("150");
    await updateFixture(page, { ...base, internal_title: "Другое окно", items: [{ ...base.items[0], unit_price: "200" }] });
    await form.getByRole("button", { name: "Сохранить", exact: true }).click();
    await page.getByRole("button", { name: "Разрешить конфликт" }).click();
    const conflict = page.getByRole("dialog", { name: "Разрешить конфликт" });
    await expect(conflict).toContainText("150");
    await expect(conflict).toContainText("200");
    await capture(page, "conflict");
    await conflict.getByRole("button", { name: "Закрыть" }).click();
    await page.getByRole("button", { name: "Разрешить конфликт" }).click();
    await conflict.getByRole("button", { name: "Оставить мои изменения" }).click();
    await saved(page);
    await expect(page.getByRole("button", { name: "Другое окно", exact: true })).toBeVisible();
    const current = await (await page.request.get(`/api/trips/${trip.id}`)).json() as TripDocument;
    expect(current.items[0].unit_price).toMatch(/^150(?:\.0+)?$/);
    expect(current.internal_title).toBe("Другое окно");
    await page.getByRole("button", { name: "Команды поездки" }).click();
    await page.getByRole("button", { name: "История версий" }).click();
    await page.getByRole("button", { name: `Восстановить версию ${current.version - 1}`, exact: true }).click();
    await page.getByRole("button", { name: "Восстановить", exact: true }).click();
    await expect(page.getByTestId("draft-status")).toContainText(`v${current.version + 1}`);
    const restored = await (await page.request.get(`/api/trips/${trip.id}`)).json() as TripDocument;
    expect(restored.items[0].unit_price).toMatch(/^200(?:\.0+)?$/);
    await page.getByRole("button", { name: "Отменить изменение" }).click();
    await saved(page);
    const undone = await (await page.request.get(`/api/trips/${trip.id}`)).json() as TripDocument;
    expect(undone.items[0].unit_price).toMatch(/^150(?:\.0+)?$/);
    expect(undone.version).toBe(restored.version + 1);
  });
});

test("failed save retains the draft and retry persists it", async ({ page }) => {
  const trip = await fixtureTrip(page);
  await page.goto(`/admin/trips/${trip.id}?section=budget`);
  const matchesTrip = (url: URL) => url.pathname === `/api/trips/${trip.id}`;
  await page.route(matchesTrip, route => route.request().method() === "PUT" ? route.abort("failed") : route.continue());
  await page.getByLabel("Наценка, %", { exact: true }).fill("17");
  await expect(page.getByRole("status").filter({ hasText: "Не удалось сохранить" })).toBeVisible();
  await expect(page.getByLabel("Наценка, %", { exact: true })).toHaveValue(/^17(?:\.0+)?$/);
  expect((await (await page.request.get(`/api/trips/${trip.id}`)).json() as TripDocument).pricing_percent).toBe("0.0000");
  await page.unroute(matchesTrip);
  await page.getByRole("alert").getByRole("button", { name: "Повторить", exact: true }).click();
  await saved(page);
  await page.reload();
  await expect(page.getByLabel("Наценка, %", { exact: true })).toHaveValue(/^17(?:\.0+)?$/);
});

test("copy is independent; archive, delete, and logout protect own trips", async ({ page }) => {
  const original = await fixtureTrip(page);
  // Login rotates any incoming token, so leave the shared fixture session out of this request.
  await page.context().clearCookies();
  const isolatedLogin = await page.request.post("/api/auth/login", { headers: apiHeaders, data: { login, password } });
  expect(isolatedLogin.ok()).toBe(true);
  const isolatedCookie = (await page.context().storageState()).cookies.find(cookie => cookie.name === "travel_session");
  expect(isolatedCookie?.value).not.toBe(authCookies[0].value);
  await page.goto("/admin/trips");
  const originalRow = page.locator(".trip-row").filter({ has: page.locator(`a[href="/admin/trips/${original.id}"]`) });
  await originalRow.getByRole("button", { name: "Копировать" }).click();
  await page.getByRole("dialog", { name: "Копировать поездку?" }).getByRole("button", { name: "Создать копию" }).click();
  await expect(page).toHaveURL(/\/admin\/trips\/[0-9a-f-]+$/);
  const copyId = new URL(page.url()).pathname.split("/").at(-1)!;
  expect(copyId).not.toBe(original.id);
  const copy = await (await page.request.get(`/api/trips/${copyId}`)).json() as TripDocument;
  expect(copy.days.map(day => day.id)).not.toEqual(original.days.map(day => day.id));
  const changed = await page.request.put(`/api/trips/${copyId}`, { headers: apiHeaders, data: { ...tripInput(copy), version: copy.version, internal_title: "Изменена только копия" } });
  expect(changed.ok()).toBe(true);
  expect((await (await page.request.get(`/api/trips/${original.id}`)).json() as TripDocument).internal_title).toBe(original.internal_title);
  await page.goto("/admin/trips");
  await originalRow.getByRole("button", { name: "В архив" }).click();
  await page.getByRole("button", { name: "Архив", exact: true }).click();
  await expect(originalRow).toContainText("В архиве");
  await originalRow.getByRole("button", { name: "Удалить", exact: true }).click();
  await page.getByRole("dialog", { name: "Удалить поездку?" }).getByRole("button", { name: "Удалить поездку" }).click();
  await expect(originalRow).toHaveCount(0);
  expect((await page.request.get(`/api/trips/${original.id}`)).status()).toBe(404);
  await page.getByRole("button", { name: "Все", exact: true }).click();
  const copyRow = page.locator(".trip-row").filter({ has: page.locator(`a[href="/admin/trips/${copyId}"]`) });
  await copyRow.getByRole("button", { name: "Удалить", exact: true }).click();
  await page.getByRole("dialog", { name: "Удалить поездку?" }).getByRole("button", { name: "Удалить поездку" }).click();
  await expect(copyRow).toHaveCount(0);
  await page.getByRole("button", { name: "Выйти" }).click();
  await expect(page).toHaveURL(/\/admin\/login(?:\?next=.+)?$/);
  expect((await page.request.get("/api/trips")).status()).toBe(401);
  await page.goto(`/admin/trips/${copyId}`);
  await expect(page).toHaveURL(/\/admin\/login(?:\?next=.+)?$/);
  const afterLogout = await fixtureTrip(page);
  expect((await page.request.get(`/api/trips/${afterLogout.id}`)).ok()).toBe(true);
});

test("two separate transfers persist in order and each contributes once", async ({ page }) => {
  const session = await page.request.post("/api/auth/login", { headers: apiHeaders, data: { login, password } });
  expect(session.ok()).toBe(true);
  const created = await page.request.post("/api/trips", { headers: apiHeaders, data: { ...newTrip(), internal_title: "Два трансфера", start_date: "2026-10-01", end_date: "2026-10-05" } });
  expect(created.ok()).toBe(true);
  let trip = await created.json() as TripDocument;
  trip = await updateFixture(page, { ...trip, participants: 5 });
  await page.goto(`/admin/trips/${trip.id}?section=day`);
  await page.getByRole("region", { name: "Добавить в маршрут" }).getByRole("button", { name: "Транспорт" }).click();
  const form = page.getByRole("dialog");
  await form.getByRole("button", { name: "Изменить категорию" }).click();
  await selectBrand(form.getByRole("combobox", { name: "Подкатегория", exact: true }), "taxi");
  await form.getByRole("button", { name: "Применить категорию" }).click();
  if (!await form.getByRole("combobox", { name: "Правило расчёта" }).isVisible()) await form.locator("strong", { hasText: /^Стоимость$/ }).click();
  await selectBrand(form.getByRole("combobox", { name: "Правило расчёта", exact: true }), "capacity");
  await form.getByLabel("Название события").fill("Трансфер из аэропорта");
  if (!await form.getByLabel("Местное время").first().isVisible()) await form.locator("summary").getByText("Расписание", { exact: true }).click();
  await form.getByLabel("Местное время").first().fill("09:00");
  await form.getByLabel("Местное время").last().fill("10:00");
  await form.getByLabel("Цена машины").fill("4000");
  await form.getByLabel("Вместимость одной машины / группы").fill("4");
  await form.getByRole("button", { name: "Сохранить", exact: true }).click();
  await saved(page);
  await page.getByRole("navigation", { name: "Разделы поездки" }).getByRole("button", { name: "День", exact: true }).click();
  await page.getByRole("region", { name: "Добавить в маршрут" }).getByRole("button", { name: "Транспорт" }).click();
  await form.getByRole("button", { name: "Изменить категорию" }).click();
  await selectBrand(form.getByRole("combobox", { name: "Подкатегория", exact: true }), "taxi");
  await form.getByRole("button", { name: "Применить категорию" }).click();
  if (!await form.getByRole("combobox", { name: "Правило расчёта" }).isVisible()) await form.locator("strong", { hasText: /^Стоимость$/ }).click();
  await selectBrand(form.getByRole("combobox", { name: "Правило расчёта", exact: true }), "capacity");
  await form.getByLabel("Название события").fill("Трансфер от вокзала");
  if (!await form.getByLabel("Местное время").first().isVisible()) await form.locator("summary").getByText("Расписание", { exact: true }).click();
  await form.getByLabel("Местное время").first().fill("11:00");
  await form.getByLabel("Местное время").last().fill("12:00");
  await form.getByLabel("Цена машины").fill("6000");
  await form.getByLabel("Вместимость одной машины / группы").fill("4");
  await form.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(page.getByRole("region", { name: "Программа дня" }).getByRole("button", { name: /Трансфер (из аэропорта|от вокзала)/ })).toHaveCount(2);
  await saved(page);
  await expect.poll(async () => (await (await page.request.get(`/api/trips/${trip.id}`)).json() as TripDocument).calculation.cost_total).toBe("20000.00");
  await page.reload();
  await expect(page.getByRole("region", { name: "Программа дня" }).getByRole("button", { name: /Трансфер (из аэропорта|от вокзала)/ })).toHaveCount(2);
  const persisted = await (await page.request.get(`/api/trips/${trip.id}`)).json() as TripDocument;
  const transfers = persisted.items.filter(item => item.type === "transfer").sort((a, b) => a.position - b.position);
  expect(transfers.map(item => item.title)).toEqual(["Трансфер из аэропорта", "Трансфер от вокзала"]);
  expect(new Set(transfers.map(item => item.id)).size).toBe(2);
  expect(transfers.map(item => item.position)).toEqual([0, 1]);
  expect(transfers.map(item => item.normalized_amount)).toEqual(["8000.00", "12000.00"]);
  expect(persisted.calculation.cost_total).toBe("20000.00");
  expect(persisted.calculation.days[0].total).toBe("20000.00");
  await page.getByRole("navigation", { name: "Разделы поездки" }).getByRole("button", { name: "Бюджет" }).click();
  const budget = page.getByRole("region", { name: "Бюджет поездки" });
  await expect(budget.getByRole("button", { name: /Трансфер из аэропорта/ })).toContainText(/8\s000,00 RUB/);
  await expect(budget.getByRole("button", { name: /Трансфер от вокзала/ })).toContainText(/12\s000,00 RUB/);
  await expect(budget.getByText("Себестоимость группы", { exact: true }).locator("..").locator("strong")).toHaveText(/20\s000,00 RUB/);
});

test("real constructor saves all seven formulas, reopens, and prints a safe client itinerary on mobile", async ({ page }) => {
  test.setTimeout(180000);
  const pageErrors: string[] = [];
  page.on("pageerror", e => pageErrors.push(e.message));
  await page.goto("/admin/login");
  await page.getByLabel("Логин", { exact: true }).fill(login);
  await page.getByLabel("Пароль", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Войти в кабинет" }).click();
  await expect(page).toHaveURL(/\/home$/);
  await page.goto("/admin/trips");
  await page.getByRole("link", { name: "Создать поездку", exact: true }).click();
  await page.getByLabel("Название поездки", { exact: true }).fill("Проверка маршрута в Японии");
  await page.locator("details > summary").filter({ hasText: "Дополнительные параметры" }).click();
  await page.getByLabel("Название для клиента", { exact: false }).fill("Пять дней в Японии");
  await page.getByLabel("Начало", { exact: true }).fill("2026-10-01");
  await page.getByLabel("Окончание", { exact: true }).fill("2026-10-05");
  await page.getByLabel("Участники", { exact: true }).fill("5");
  await page.getByLabel("Заметка для клиента", { exact: true }).fill("Клиентская заметка поездки");
  await page.getByLabel("Внутренняя заметка", { exact: false }).fill("PRIVATE_TRIP_SECRET");
  await page.getByRole("button", { name: "Создать поездку", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/trips\/[0-9a-f-]+\?section=calendar/);
  const tripId = new URL(page.url()).pathname.split("/").at(-1)!;
  const url = `/admin/trips/${tripId}`;
  const created = await (await page.request.get(`/api/trips/${tripId}`)).json() as TripDocument;
  const nextDay = created.days.find(day => day.date === "2026-10-02");
  expect(nextDay).toBeDefined();
  await page.locator(".trip-calendar-dates").getByRole("button", { name: /Изменить день/ }).first().click();
  await page.getByRole("button", { name: "Детали дня" }).click();
  let modal = page.getByRole("dialog");
  await modal.getByLabel("Страна", { exact: true }).fill("Япония");
  await modal.getByLabel("Город", { exact: true }).fill("Токио");
  await modal.getByLabel("Описание для клиента", { exact: true }).fill("Клиентская заметка дня");
  await modal.getByLabel("Внутренняя заметка", { exact: false }).fill("PRIVATE_DAY_SECRET");
  await modal.getByRole("button", { name: "Сохранить день" }).click();
  await page.getByRole("navigation", { name: "Дни поездки" }).getByRole("button").nth(2).click();
  await page.getByRole("button", { name: "Детали дня" }).click();
  modal = page.getByRole("dialog");
  await modal.getByLabel("Страна", { exact: true }).fill("Италия");
  await modal.getByLabel("Город", { exact: true }).fill("Рим");
  await modal.getByLabel("Место", { exact: true }).fill("Центр");
  await modal.getByRole("button", { name: "Сохранить день" }).click();
  await expect(page.getByRole("button", { name: "Проверка маршрута в Японии", exact: true })).toBeVisible();
  await saved(page);
  const savedDays = await (await page.request.get(`/api/trips/${created.id}`)).json() as TripDocument;
  expect(savedDays.days.map(day => [day.country, day.city, day.place])).toEqual(expect.arrayContaining([["Япония", "Токио", ""], ["Италия", "Рим", "Центр"]]));
  await page.getByRole("navigation", { name: "Разделы поездки" }).getByRole("button", { name: "День", exact: true }).click();
  await page.getByRole("navigation", { name: "Дни поездки" }).getByRole("button").first().click();
  const items = [
    { label: "Перелёт", category: "Перелёт", price: "35000", mode: "per_person", priceLabel: "Цена билета" },
    { label: "Трансфер", category: "Транспорт", subtype: "taxi", price: "4000", mode: "capacity", priceLabel: "Цена машины" },
    { label: "Проживание", category: "Проживание", price: "10000", mode: "hotel", priceLabel: "Цена номера за ночь" },
    { label: "Активность", category: "Впечатления", subtype: "activity", price: "2000", mode: "per_person", priceLabel: "Цена на человека", subgroup: "3" },
    { label: "Экскурсия", category: "Впечатления", subtype: "excursion", price: "15000", mode: "fixed", priceLabel: "Цена за единицу" },
    { label: "Страховка", category: "Страховка", expense: true, price: "100", mode: "per_person_per_day", priceLabel: "Цена за единицу", days: "5" },
    { label: "Аренда транспорта", category: "Транспорт", subtype: "rental", price: "1000", mode: "per_day", priceLabel: "Цена за единицу", days: "3", quantity: "2" },
    { label: "Прочее", category: "Другое", expense: true, price: "750", mode: "manual", priceLabel: "Итоговая сумма" },
    { label: "Прочее", category: "Другое", expense: true, price: "10", mode: "fixed", priceLabel: "Цена за единицу", quantity: "2", currency: "EUR" },
  ];
  for (const item of items) {
    await page.getByRole("navigation", { name: "Разделы поездки" }).getByRole("button", { name: item.expense ? "Бюджет" : "День", exact: true }).click();
    const section = item.expense ? "Дополнительные расходы" : "Добавить в маршрут";
    await page.getByRole("region", { name: section }).getByRole("button", { name: item.category, exact: true }).click();
    modal = page.getByRole("dialog");
    if (item.subtype) {
      await modal.getByRole("button", { name: "Изменить категорию" }).click();
      await selectBrand(modal.getByRole("combobox", { name: "Подкатегория", exact: true }), item.subtype);
      await modal.getByRole("button", { name: "Применить категорию" }).click();
    }
    await selectBrand(modal.getByRole("combobox", { name: "Правило расчёта", exact: true }), item.mode);
    await modal.getByLabel(item.priceLabel, { exact: true }).fill(item.price);
    if (item.mode === "hotel") await modal.getByRole("group", { name: "Выезд" }).getByLabel("Дата", { exact: true }).fill("2026-10-05");
    if (item.days) await modal.getByLabel("Число дней", { exact: false }).fill(item.days);
    if (item.quantity) { await modal.getByText("Дополнительные параметры", { exact: true }).click(); await modal.getByLabel("Количество", { exact: true }).fill(item.quantity); }
    if (item.subgroup) { await selectBrand(modal.getByRole("combobox", { name: "Участники", exact: true }), "manual"); await modal.getByLabel("Количество участников").fill(item.subgroup); }
    if (item.currency) { await selectBrand(modal.getByRole("combobox", { name: "Валюта цены", exact: true }), item.currency); await modal.getByLabel("Курс EUR", { exact: false }).fill("96.20"); }
    if (item.category === "Транспорт" || item.category === "Впечатления") {
      const time = modal.getByLabel("Местное время").first();
      if (!await time.isVisible()) await modal.locator("summary").getByText("Расписание", { exact: true }).click();
      await time.fill("09:00");
      await modal.getByLabel("Местное время").last().fill("10:00");
    }
    if (item.label === "Перелёт") {
      await modal.getByLabel("Местное время").first().fill("23:00");
      await modal.getByLabel("Местное время").last().fill("02:00");
      await expect(modal.getByRole("combobox", { name: "Дата окончания" }).locator("..").locator("select")).toHaveValue(nextDay!.id);
      await modal.getByText("Описание для клиента", { exact: true }).click();
      await modal.getByLabel("Важная информация для клиента", { exact: true }).fill("Клиентская заметка элемента");
      await modal.getByText("Внутренние заметки", { exact: true }).click();
      await modal.getByLabel("Внутренняя заметка", { exact: false }).fill("PRIVATE_ITEM_SECRET");
    }
    await modal.getByRole("button", { name: "Сохранить", exact: true }).click();
    await expect(modal, `${item.label}: ${await modal.getByRole("alert").allTextContents()}`).not.toBeVisible();
  }
  await page.getByRole("navigation", { name: "Разделы поездки" }).getByRole("button", { name: "Бюджет", exact: true }).click();
  const cost = page.getByText("Себестоимость группы", { exact: true }).locator("..").locator("strong");
  const clientPrice = page.getByText("Цена продажи группы", { exact: true }).locator("..").locator("strong");
  await expect(cost).toHaveText("335 174,00 RUB");
  await page.getByLabel("Наценка, %", { exact: true }).fill("20");
  await expect(clientPrice).toHaveText("402 208,80 RUB");
  await selectBrand(page.getByRole("combobox", { name: "Способ расчёта цены", exact: true }), "target_margin");
  await expect(clientPrice).toHaveText("418 967,50 RUB");
  await saved(page);
  await page.screenshot({ path: "test-results/constructor-desktop.png", fullPage: true });
  await page.reload();
  await expect(cost).toHaveText("335 174,00 RUB");
  await page.getByRole("navigation", { name: "Разделы поездки" }).getByRole("button", { name: "Календарь", exact: true }).click();
  await expect(page.getByRole("button", { name: /Открыть перелёт Перелёт 1, 2026-10-01, 23:00 — 24:00/ })).toBeVisible();
  await expect(page.locator(".trip-calendar-day-heading").first()).toContainText("Токио");
  await expect(page.locator(".trip-calendar-day-heading").nth(2)).toContainText("Рим");
  let persisted = await (await page.request.get(`/api/trips/${tripId}`)).json() as TripDocument;
  expect(persisted.items.find(item => item.type === "flight")).toMatchObject({ start_time: "23:00:00", end_time: "02:00:00", end_day_id: nextDay!.id });
  expect(persisted.days).toHaveLength(5);
  expect(persisted.days.map(day => [day.country, day.city, day.place])).toEqual(expect.arrayContaining([["Япония", "Токио", ""], ["Италия", "Рим", "Центр"]]));
  expect(persisted.items.map(item => item.calculation_mode)).toEqual(expect.arrayContaining(["per_person", "capacity", "hotel", "fixed", "per_person_per_day", "per_day", "manual"]));
  expect(persisted.items.find(item => item.currency === "EUR")).toMatchObject({ original_amount: "20.00", rate_used: "96.20000000", normalized_amount: "1924.00" });
  await page.getByRole("button", { name: "Команды поездки" }).click();
  await page.getByRole("button", { name: "Настройки", exact: true }).click();
  modal = page.getByRole("dialog");
  await modal.getByLabel("Участники", { exact: true }).fill("9");
  await modal.getByRole("button", { name: "Применить изменения" }).click();
  await saved(page);
  await page.getByRole("navigation", { name: "Разделы поездки" }).getByRole("button", { name: "Бюджет", exact: true }).click();
  await expect(cost).toHaveText("561 174,00 RUB");
  await expect(clientPrice).toHaveText("701 467,50 RUB");
  persisted = await (await page.request.get(`/api/trips/${tripId}`)).json() as TripDocument;
  expect(persisted.calculation.cost_per_person).toBe("62352.67");
  expect(persisted.items.find(item => item.type === "activity")?.normalized_amount).toBe("6000.00");
  expect(persisted.items.filter(item => item.type === "transfer")
    .map(item => ({ subtype: item.subtype, calculation_mode: item.calculation_mode, normalized_amount: item.normalized_amount }))
    .sort((a, b) => (a.subtype ?? "").localeCompare(b.subtype ?? ""))).toEqual([
      { subtype: "rental", calculation_mode: "per_day", normalized_amount: "6000.00" },
      { subtype: "taxi", calculation_mode: "capacity", normalized_amount: "12000.00" },
    ]);
  expect(persisted.items.find(item => item.type === "hotel")?.normalized_amount).toBe("200000.00");
  await page.getByRole("navigation", { name: "Разделы поездки" }).getByRole("button", { name: "Клиентская редакция" }).click();
  await page.getByRole("button", { name: "Опубликовать" }).click();
  const clientTab = page.waitForEvent("popup");
  await page.getByRole("link", { name: "Открыть опубликованное" }).click();
  const publicPage = await clientTab;
  await expect(publicPage.getByRole("heading", { name: "Пять дней в Японии", exact: true })).toBeVisible();
  await publicPage.getByRole("button", { name: "Практический план", exact: true }).click();
  await expect(publicPage.getByRole("button", { name: "Выбрать событие: Перелёт 1" })).toBeVisible();
  for (const text of ["Клиентская заметка поездки", "Клиентская заметка дня", "Клиентская заметка элемента"]) await expect(publicPage.getByText(text, { exact: true })).toBeVisible();
  await expect(publicPage.locator("body")).not.toContainText("PRIVATE_");
  const token = new URL(publicPage.url()).pathname.split("/").at(-1);
  const preview = await (await page.request.get(`/api/public/trips/${token}`)).json();
  for (const privateField of ["internal_note", "unit_price", "rates", "pricing_percent", "cost_total", "profit", "normalized_amount"]) expect(JSON.stringify(preview)).not.toContain(`"${privateField}"`);
  await expect(publicPage.getByRole("article").first()).not.toContainText("561");
  await publicPage.close();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url);
  await page.getByRole("button", { name: "← Вернуться к маршруту" }).click();
  await page.getByRole("navigation", { name: "Разделы поездки" }).getByRole("button", { name: "Бюджет", exact: true }).click();
  await expect(cost).toHaveText("561 174,00 RUB");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole("navigation", { name: "Разделы поездки" }).getByRole("button", { name: "День", exact: true }).click();
  await page.getByRole("region", { name: "Добавить в маршрут" }).getByRole("button", { name: "Транспорт" }).click();
  await expect(page.getByRole("dialog").getByRole("button", { name: "Сохранить", exact: true })).toBeVisible();
  await page.screenshot({ path: "test-results/constructor-mobile-form.png", fullPage: true });
  await page.getByRole("dialog").getByRole("button", { name: "Отмена", exact: true }).click();
  await expect(page.getByRole("region", { name: "Добавить в маршрут" })).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test("calendar opens overnight travel and hotel from a tablet without page overflow", async ({ page }) => {
  let trip = await fixtureTrip(page);
  const input = tripInput(trip);
  input.days[0].status = "День вылета с длинным описанием подготовки к поездке и подробными примечаниями для всей группы путешественников";
  input.items = [
    { ...newItem("flight", trip.days[0], "RUB", trip.start_date), title: "Ночной рейс", start_time: "23:00", end_time: "01:00", end_day_id: trip.days[1].id, external_url: "https://example.com/ticket", unit_price: "1000" },
    { ...newItem("hotel", trip.days[0], "RUB", trip.start_date), title: "Отель у моря", check_in: trip.days[0].date, check_out: trip.days[2].date, check_in_time: "15:00", check_out_time: "11:00", unit_price: "2000" },
    { ...newItem("other", null, "RUB", trip.start_date), title: "Общий сбор", unit_price: "300" },
  ];
  const response = await page.request.put(`/api/trips/${trip.id}`, { headers: apiHeaders, data: { ...input, version: trip.version } });
  expect(response.ok(), await response.text()).toBe(true);
  trip = await response.json() as TripDocument;
  await page.setViewportSize({ width: 820, height: 1180 });
  await page.goto(`/admin/trips/${trip.id}`);
  const calendar = page.getByRole("region", { name: "Календарь поездки" });
  await expect(calendar.getByRole("button", { name: /День вылета/ })).toBeVisible();
  const firstDay = calendar.locator('.trip-calendar-day[data-date="2026-10-01"]');
  const secondDay = calendar.locator('.trip-calendar-day[data-date="2026-10-02"]');
  const thirdDay = calendar.locator('.trip-calendar-day[data-date="2026-10-03"]');
  await expect(calendar.locator(".trip-calendar-day-heading")).toContainText([/1 окт/, /2 окт/, /3 окт/]);
  const departure = firstDay.getByRole("button", { name: "Открыть перелёт Ночной рейс, 2026-10-01, 23:00 — 24:00" });
  const arrival = secondDay.getByRole("button", { name: "Открыть перелёт Ночной рейс, 2026-10-02, 00:00 — 01:00" });
  await expect(departure).toContainText("23:00 — 24:00");
  await expect(arrival).toContainText("00:00 — 01:00");
  const hotelBar = calendar.getByRole("button", { name: "Открыть отель Отель у моря, 2026-10-01 — 2026-10-03" });
  await expect(hotelBar).toContainText("2026-10-01 — 2026-10-03");
  const headerGap = await calendar.locator(".trip-calendar-scroll").evaluate(scroll => {
    scroll.scrollTop = 180;
    const dates = scroll.querySelector(".trip-calendar-dates")!.getBoundingClientRect();
    const hotels = scroll.querySelector(".trip-calendar-hotels")!.getBoundingClientRect();
    return Math.round(hotels.top - dates.bottom);
  });
  expect(headerGap).toBe(0);
  const checkIn = firstDay.getByRole("button", { name: "Открыть отель Отель у моря: заезд в 15:00" });
  const checkOut = thirdDay.getByRole("button", { name: "Открыть отель Отель у моря: выезд в 11:00" });
  await expect(checkIn).toContainText("Заезд 15:00");
  await expect(checkOut).toContainText("Выезд 11:00");
  await departure.click();
  const panel = page.getByRole("dialog");
  await expect(panel).toHaveClass(/modal-panel/);
  await panel.locator("summary").getByText("Маршрут", { exact: true }).click();
  await expect(panel.getByLabel("Название события")).toHaveValue("Ночной рейс");
  await panel.getByText("Билеты и ссылки", { exact: true }).click();
  const ticketLink = panel.getByRole("link", { name: "Открыть ссылку «Сайт авиакомпании»" });
  await expect(ticketLink).toHaveAttribute("href", "https://example.com/ticket");
  await expect(ticketLink).toHaveAttribute("target", "_blank");
  await expect(ticketLink).toHaveAttribute("rel", "noopener noreferrer");
  await panel.getByRole("button", { name: "Отмена", exact: true }).click();
  await arrival.click();
  await panel.locator("summary").getByText("Маршрут", { exact: true }).click();
  await expect(panel.getByLabel("Название события")).toHaveValue("Ночной рейс");
  await panel.getByLabel("Название события").fill("Рейс после полуночи");
  await panel.getByRole("button", { name: "Сохранить", exact: true }).click();
  await saved(page);
  await expect(firstDay.getByRole("button", { name: /Рейс после полуночи, 2026-10-01, 23:00 — 24:00/ })).toBeVisible();
  await hotelBar.click();
  await panel.locator("summary").getByText("Маршрут", { exact: true }).click();
  await expect(panel.getByLabel("Название события")).toHaveValue("Отель у моря");
  await panel.getByRole("button", { name: "Отмена", exact: true }).click();
  await checkIn.click();
  await panel.locator("summary").getByText("Маршрут", { exact: true }).click();
  await expect(panel.getByLabel("Название события")).toHaveValue("Отель у моря");
  await panel.getByRole("button", { name: "Отмена", exact: true }).click();
  await checkOut.click();
  await panel.locator("summary").getByText("Маршрут", { exact: true }).click();
  await expect(panel.getByLabel("Название события")).toHaveValue("Отель у моря");
  await panel.getByRole("tab", { name: "Расписание", exact: true }).click();
  await expect(panel.getByRole("group", { name: "Выезд" }).getByLabel("Местное время")).toHaveValue(/^11:00(?::00)?$/);
  await panel.getByRole("button", { name: "Отмена", exact: true }).click();
  await page.reload();
  await secondDay.getByRole("button", { name: "Открыть перелёт Рейс после полуночи, 2026-10-02, 00:00 — 01:00" }).click();
  await panel.getByRole("tab", { name: "Расписание", exact: true }).click();
  await expect(panel.getByRole("combobox", { name: "Дата окончания" }).locator("..").locator("select")).toHaveValue(trip.days[1].id);
  await panel.getByRole("tab", { name: "Основное", exact: true }).click();
  await panel.getByText("Билеты и ссылки", { exact: true }).click();
  await expect(ticketLink).toHaveAttribute("href", "https://example.com/ticket");
  await panel.getByRole("button", { name: "Отмена", exact: true }).click();
  await page.getByRole("navigation", { name: "Разделы поездки" }).getByRole("button", { name: "Бюджет" }).click();
  await expect(page.getByRole("region", { name: "Дополнительные расходы" })).toContainText("Общий сбор");
  await expect(page.getByText("Себестоимость группы", { exact: true }).locator("..").locator("strong")).toHaveText("6 300,00 RUB");
  await page.getByRole("navigation", { name: "Разделы поездки" }).getByRole("button", { name: "Календарь" }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.setViewportSize({ width: 390, height: 844 });
  await selectBrand(calendar.getByRole("combobox", { name: "Масштаб календаря", exact: true }), "1");
  await expect(calendar.locator(".trip-calendar-day-heading")).toHaveCount(1);
  const before = await calendar.locator(".trip-calendar-day-heading strong").textContent();
  await calendar.getByRole("button", { name: "Следующие дни" }).click();
  await expect(calendar.locator(".trip-calendar-day-heading")).toHaveCount(1);
  await expect(calendar.locator(".trip-calendar-day-heading strong")).not.toHaveText(before ?? "");
  await expect(calendar.locator(".trip-calendar-day-heading strong")).toContainText("2 окт");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole("navigation", { name: "Разделы поездки" }).getByRole("button", { name: "Бюджет" }).click();
  await page.getByRole("region", { name: "Дополнительные расходы" }).getByRole("button", { name: /Общий сбор/ }).click();
  await expect(page.getByRole("dialog")).toHaveClass(/modal-panel/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("empty calendar, date navigation and item panel fit tablet and phone", async ({ page }) => {
  const trip = await fixtureTrip(page);
  await page.setViewportSize({ width: 820, height: 1180 });
  await page.goto(`/admin/trips/${trip.id}`);
  const calendar = page.getByRole("region", { name: "Календарь поездки" });
  const calendarScroll = calendar.locator(".trip-calendar-scroll");
  await page.setViewportSize({ width: 820, height: 900 });
  const tallViewport = await calendarScroll.evaluate(element => ({ height: element.getBoundingClientRect().height, scrollHeight: element.scrollHeight, clientHeight: element.clientHeight }));
  expect(tallViewport.height).toBeGreaterThan(600);
  expect(tallViewport.height).toBeLessThanOrEqual(640);
  expect(tallViewport.scrollHeight).toBeGreaterThan(tallViewport.clientHeight);
  await page.setViewportSize({ width: 820, height: 768 });
  const shortTablet = await calendarScroll.evaluate(element => {
    element.scrollTop = element.scrollHeight;
    const lastHour = element.querySelector<HTMLElement>(".trip-calendar-hours > span:last-child")!.getBoundingClientRect();
    const viewport = element.getBoundingClientRect();
    return { height: viewport.height, scrollHeight: element.scrollHeight, clientHeight: element.clientHeight, lastHourVisible: lastHour.top < viewport.bottom && lastHour.bottom > viewport.top };
  });
  expect(shortTablet.height).toBeGreaterThan(500);
  expect(shortTablet.height).toBeLessThan(tallViewport.height);
  expect(shortTablet.scrollHeight).toBeGreaterThan(shortTablet.clientHeight);
  expect(shortTablet.lastHourVisible).toBe(true);
  await page.setViewportSize({ width: 820, height: 1180 });
  await expect(calendar.locator(".trip-calendar-day-heading")).toHaveCount(3);
  await expect(calendar).toContainText("Выберите свободный интервал в сетке");
  await page.getByRole("navigation", { name: "Разделы поездки" }).getByRole("button", { name: "День", exact: true }).click();
  await expect(page.getByRole("region", { name: "Добавить в маршрут" })).toBeVisible();
  await page.getByRole("navigation", { name: "Разделы поездки" }).getByRole("button", { name: "Календарь", exact: true }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: "test-results/calendar-tablet.png", fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(calendar.locator(".trip-calendar-day-heading")).toHaveCount(1);
  await calendar.getByRole("button", { name: "Следующие дни" }).click();
  await expect(calendar.locator(".trip-calendar-day-heading")).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole("navigation", { name: "Разделы поездки" }).getByRole("button", { name: "День", exact: true }).click();
  await page.getByRole("region", { name: "Добавить в маршрут" }).getByRole("button", { name: "Перелёт", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveClass(/modal-panel/);
  await expect(page.getByRole("dialog").getByRole("button", { name: "Сохранить", exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: "test-results/calendar-phone-panel.png", fullPage: true });
});

test("item panel slides fully beyond the right edge and reopens on tablet", async ({ page }) => {
  const trip = await fixtureTrip(page);
  await page.setViewportSize({ width: 820, height: 1180 });
  await page.goto(`/admin/trips/${trip.id}`);
  await page.getByRole("navigation", { name: "Разделы поездки" }).getByRole("button", { name: "День", exact: true }).click();
  const addFlight = page.getByRole("region", { name: "Добавить в маршрут" }).getByRole("button", { name: "Перелёт", exact: true });
  await addFlight.click();
  const panel = page.locator(".modal-panel");
  await expect(panel).toBeVisible();

  await panel.getByRole("button", { name: "Закрыть" }).click();
  await expect(panel).toHaveAttribute("data-state", "closed");
  const exitPosition = await panel.evaluate(element => {
    const slide = element.getAnimations().find(animation =>
      (animation.effect as KeyframeEffect | null)?.getKeyframes().some(frame => "transform" in frame),
    );
    if (!slide) throw new Error("Panel exit animation is missing");
    slide.finish();
    return { left: element.getBoundingClientRect().left, viewport: innerWidth };
  });
  expect(exitPosition.left).toBeGreaterThanOrEqual(exitPosition.viewport);
  await expect(panel).toHaveCount(0);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await addFlight.click();
  await expect(panel).toBeVisible();
  const duration = await panel.evaluate(element => parseFloat(getComputedStyle(element).animationDuration));
  expect(duration).toBeLessThan(0.01);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("items without a complete valid time interval stay editable below the calendar", async ({ page }) => {
  const trip = await fixtureTrip(page);
  const items = [
    { ...newItem("activity", trip.days[0], "RUB", trip.start_date), title: "Только начало", start_time: "09:00" },
    { ...newItem("activity", trip.days[0], "RUB", trip.start_date), title: "Только окончание", end_time: "10:00" },
    { ...newItem("activity", trip.days[0], "RUB", trip.start_date), title: "Нулевой интервал", start_time: "11:00", end_time: "11:00" },
  ];
  const calculation = calculateTrip({ ...tripInput(trip), items });
  const document = { ...trip, items: items.map(item => ({ ...item, original_amount: "0.00", rate_used: "1.00000000", normalized_amount: "0.00" })), calculation };
  await page.route(`**/api/trips/${trip.id}`, route => route.request().method() === "GET" ? route.fulfill({ json: document }) : route.continue());
  await page.goto(`/admin/trips/${trip.id}`);
  const list = page.locator(".unscheduled-section");
  for (const title of ["Только начало", "Только окончание", "Нулевой интервал"]) {
    await expect(list.getByRole("button", { name: new RegExp(title) })).toBeVisible();
  }
  await list.getByRole("button", { name: /Только начало/ }).click();
  await page.getByRole("dialog").getByText("Маршрут", { exact: true }).click();
  await expect(page.getByRole("dialog").getByLabel("Название события")).toHaveValue("Только начало");
});
