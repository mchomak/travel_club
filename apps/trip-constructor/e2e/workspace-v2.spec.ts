import { selectBrand } from "./brand-select";
import { recordSynthetic } from "./synthetic-fixture";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import type { TripDocument } from "../src/lib/contracts";
import { newItem, newTrip } from "../src/lib/trip-ui";
import { tripInput } from "../src/lib/trips";
import { database } from "./test-database";
import { requirePlaywrightBaseURL } from "./isolation-guard";

const login = `w${randomBytes(4).toString("hex")}`;
const password = randomBytes(32).toString("base64url");
const headers = { "X-Requested-With": "TravelClub" };
test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true });
let cookies: Awaited<ReturnType<APIRequestContext["storageState"]>>["cookies"] = [];

test.beforeAll(async ({ playwright }) => {
  database("import json,sys; from app.db import SessionLocal; from app.bootstrap import create_admin; p=json.load(sys.stdin); db=SessionLocal(); create_admin(db,p['login'],p['password']); db.close()", { login, password });
  const api = await playwright.request.newContext({ baseURL: requirePlaywrightBaseURL(process.env.PLAYWRIGHT_BASE_URL) });
  try {
    expect((await api.post("/api/auth/login", { headers, data: { login, password } })).ok()).toBe(true);
    cookies = (await api.storageState()).cookies.filter(cookie => cookie.name === "travel_session");
    expect(cookies).toHaveLength(1);
  } finally { await api.dispose(); }
});

test.afterAll(() => {
  if (process.env.CONSTRUCTOR_UI_COMPARE_KEEP === "1") return;
  // The isolation guard selects a disposable database; remove only this run's owner and trips.
  database("import json,sys; from sqlalchemy import select,delete; from app.db import SessionLocal; from app.models import User,Trip,LoginAttempt; p=json.load(sys.stdin); db=SessionLocal(); user=db.scalar(select(User).where(User.login==p['login'])); db.execute(delete(Trip).where(Trip.created_by==user.id)) if user else None; db.delete(user) if user else None; db.execute(delete(LoginAttempt).where(LoginAttempt.login==p['login'])); db.commit(); db.close()", { login });
});

test("v2 map and work records survive offline synchronization and stay private", async ({ page, context }) => {
  await context.addCookies(cookies);
  await page.route("**/api/maps/config", route => route.fulfill({ json: { maps_key: "TEST_ONLY_MAPS_KEY_NOT_VALID", search_enabled: false, routing_enabled: false } }));
  await page.route("https://maps.geoapify.com/**", route => route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#e6ede5"/></svg>' }));
  const created = await page.request.post("/api/trips", { headers, data: { ...newTrip(), internal_title: "E2E v2 workspace", start_date: "2026-10-01", end_date: "2026-10-02" } });
  expect(created.ok()).toBe(true);
  const trip = await created.json() as TripDocument;
  if (process.env.CONSTRUCTOR_UI_COMPARE_KEEP === "1") await recordSynthetic("workspace-v2.spec.ts", login, trip.id);
  const input = tripInput(trip);
  input.days[1].internal_note = "PRIVATE_V2_DAY";
  input.items = [
    { ...newItem("activity", input.days[0], input.base_currency, input.start_date), title: "Музей v2", start_time: "10:00", end_time: "11:00", internal_note: "PRIVATE_V2_ITEM", map_place: { name: "Музей", address: "Тестовая точка", latitude: 31.23, longitude: 121.47, provider: "manual" } },
    { ...newItem("activity", input.days[0], input.base_currency, input.start_date), title: "Сад v2", start_time: "14:00", end_time: "15:00", map_place: { name: "Сад", address: "Вторая тестовая точка", latitude: 31.235, longitude: 121.475, provider: "manual" } },
  ];
  const seeded = await page.request.put(`/api/trips/${trip.id}`, { headers, data: { ...input, version: trip.version } });
  expect(seeded.ok(), await seeded.text()).toBe(true);

  await page.goto(`/admin/trips/${trip.id}?section=map&day=${trip.days[0].id}`);
  const map = page.getByRole("region", { name: "Карта дня", exact: true });
  const places = map.getByRole("list", { name: "Места дня" });
  const canvas = map.getByLabel("Карта выбранного дня", { exact: true });
  const start = map.getByRole("combobox", { name: "Начало дня" });
  await expect(canvas).toBeInViewport({ ratio: 0.5, timeout: 15000 });
  await places.getByRole("listitem").filter({ hasText: "Начало дня" }).getByRole("button", { name: "Указать место" }).click();
  await expect(start).toBeFocused();
  await start.press("Escape");
  const museum = places.getByRole("listitem").filter({ hasText: "Музей v2" });
  await museum.getByRole("button", { name: "Выбрать" }).click();
  await expect(museum.getByRole("button", { name: "Выбрать" })).toHaveAttribute("aria-pressed", "true");
  await expect(map.getByRole("button", { name: "Открыть событие" })).toBeVisible();
  const qa = process.env.PLAYWRIGHT_QA_DIR;
  if (qa) {
    await expect.poll(() => canvas.locator("img.leaflet-tile-loaded").count()).toBeGreaterThan(0);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: join(qa, "06-map-selected.png"), animations: "disabled" });
  }
  await selectBrand(map.getByRole("combobox", { name: "День" }), trip.days[1].id);
  await expect(page).toHaveURL(new RegExp(`day=${trip.days[1].id}`));
  await expect(places).not.toContainText("Музей v2");

  await page.getByRole("navigation", { name: "Разделы поездки" }).getByRole("button", { name: "Заметки" }).click();
  await page.getByLabel("Внутренняя заметка поездки").fill("PRIVATE_V2_TRIP");
  await page.getByLabel("Новая заметка").fill("PRIVATE_V2_NOTE");
  await page.getByRole("button", { name: "Добавить заметку" }).click();
  await page.getByLabel("Новое дело").fill("PRIVATE_V2_TASK");
  await page.getByRole("button", { name: "Добавить", exact: true }).click();
  await page.getByLabel("Имя нового контакта").fill("PRIVATE_V2_CONTACT");
  await page.getByRole("button", { name: "Добавить контакт" }).click();
  await page.getByRole("button", { name: "Удалить заметку" }).click();
  await expect(page.getByLabel("Отдельная заметка 1")).toHaveCount(0);
  await page.getByRole("status").filter({ hasText: "Запись удалена" }).getByRole("button", { name: "Отменить" }).click();
  await expect(page.getByLabel("Отдельная заметка 1")).toHaveValue("PRIVATE_V2_NOTE");
  const dayNote = page.getByLabel(`Внутренняя заметка дня ${trip.days[1].date}`);
  await dayNote.fill("PRIVATE_V2_DAY_FROM_NOTES");
  await dayNote.locator("..").getByRole("button", { name: "Перейти" }).click();
  await page.getByRole("button", { name: "Детали дня" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Внутренняя заметка")).toHaveValue("PRIVATE_V2_DAY_FROM_NOTES");
  await dialog.getByLabel("Внутренняя заметка").fill("PRIVATE_V2_DAY_FROM_DAY");
  await dialog.getByRole("button", { name: "Сохранить день" }).click();
  await page.getByRole("navigation", { name: "Разделы поездки" }).getByRole("button", { name: "Заметки" }).click();
  await expect(dayNote).toHaveValue("PRIVATE_V2_DAY_FROM_DAY");
  await expect(page.getByTestId("draft-status")).toContainText("На сервере", { timeout: 15000 });
  await context.setOffline(true);
  try {
    await page.getByRole("checkbox", { name: "Выполнено: PRIVATE_V2_TASK" }).check();
    await expect(page.getByTestId("draft-status")).toContainText("На устройстве");
  } finally { await context.setOffline(false); }
  await expect(page.getByTestId("draft-status")).toContainText("На сервере", { timeout: 15000 });
  const reopened = await page.request.get(`/api/trips/${trip.id}`);
  expect(reopened.ok()).toBe(true);
  const stored = await reopened.json() as TripDocument;
  expect(stored.internal_note).toBe("PRIVATE_V2_TRIP");
  expect(stored.notes).toEqual([expect.objectContaining({ text: "PRIVATE_V2_NOTE" })]);
  expect(stored.tasks).toEqual([expect.objectContaining({ text: "PRIVATE_V2_TASK", done: true })]);
  expect(stored.contacts).toEqual([expect.objectContaining({ name: "PRIVATE_V2_CONTACT" })]);
  expect(stored.days[1].internal_note).toBe("PRIVATE_V2_DAY_FROM_DAY");
  expect(stored.items.find(item => item.title === "Музей v2")?.internal_note).toBe("PRIVATE_V2_ITEM");
  await page.reload();
  await expect(page.getByRole("checkbox", { name: "Выполнено: PRIVATE_V2_TASK" })).toBeChecked();
  await expect(page.getByLabel("Отдельная заметка 1")).toHaveValue("PRIVATE_V2_NOTE");
  if (qa) {
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: join(qa, "06-work-records.png"), animations: "disabled" });
  }

  await page.getByRole("navigation", { name: "Разделы поездки" }).getByRole("button", { name: "Клиентская редакция" }).click();
  const showPreview = page.getByRole("button", { name: "Показать предпросмотр" });
  if (await showPreview.isVisible()) await showPreview.click();
  await expect(page.frameLocator('iframe[title="Предпросмотр клиентской программы"]').locator("body")).toBeVisible();
  await page.getByRole("button", { name: "Опубликовать", exact: true }).click();
  const popup = page.waitForEvent("popup");
  await page.getByRole("link", { name: "Открыть опубликованное" }).click();
  const publicPage = await popup;
  const token = new URL(publicPage.url()).pathname.split("/").at(-1);
  const publicResponse = await page.request.get(`/api/public/trips/${token}`);
  expect(publicResponse.ok()).toBe(true);
  expect(JSON.stringify(await publicResponse.json())).not.toContain("PRIVATE_V2_");
  await expect(publicPage.locator("body")).not.toContainText("PRIVATE_V2_");
  await publicPage.close();
});
