import { expect, test, type APIRequestContext } from "@playwright/test";
import { randomBytes } from "node:crypto";
import type { TripDocument } from "../src/lib/contracts";
import { newItem, newTrip } from "../src/lib/trip-ui";
import { tripInput } from "../src/lib/trips";
import { database } from "./test-database";
import { requirePlaywrightBaseURL } from "./isolation-guard";
import { recordSynthetic } from "./synthetic-fixture";

const headers = { "X-Requested-With": "TravelClub" };
const login = `client-e2e-${randomBytes(6).toString("hex")}`;
const password = randomBytes(32).toString("base64url");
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
  database("import json,sys; from sqlalchemy import select,delete; from app.db import SessionLocal; from app.models import User,Trip,LoginAttempt; p=json.load(sys.stdin); db=SessionLocal(); user=db.scalar(select(User).where(User.login==p['login'])); db.execute(delete(Trip).where(Trip.created_by==user.id)) if user else None; db.delete(user) if user else None; db.execute(delete(LoginAttempt).where(LoginAttempt.login==p['login'])); db.commit(); db.close()", { login });
});

test("client editor previews draft changes and keeps publication separate", async ({ page, context, browser }) => {
  test.setTimeout(90000);
  await context.addCookies(cookies);
  const created = await page.request.post("/api/trips", { headers, data: { ...newTrip(), internal_title: "E2E редакция", start_date: "2028-05-01", end_date: "2028-05-02" } });
  expect(created.ok()).toBe(true);
  const trip = await created.json() as TripDocument;
  if (process.env.CONSTRUCTOR_UI_COMPARE_KEEP === "1") await recordSynthetic("client-editor.spec.ts", login, trip.id);
  const input = tripInput(trip);
  input.client_title = "Исходная поездка";
  input.internal_note = "PRIVATE_CLIENT_E2E_TRIP";
  input.days[0].title = "Рабочий день";
  input.items = [{ ...newItem("activity", input.days[0], input.base_currency, input.start_date), title: "Музей", description: "Рабочее описание", internal_note: "PRIVATE_CLIENT_E2E_ITEM", start_time: "10:00", end_time: "11:00", unit_price: "37191" }];
  const seeded = await page.request.put(`/api/trips/${trip.id}`, { headers, data: { ...input, version: trip.version } });
  expect(seeded.ok()).toBe(true);
  const saved = await seeded.json() as TripDocument;
  const publication = await page.request.post(`/api/trips/${trip.id}/public-link?expected_version=${saved.version}`, { headers });
  expect(publication.ok()).toBe(true);
  const token = (await publication.json()).token as string;
  const publicPath = `/api/public/trips/${token}`;

  await page.goto(`/admin/trips/${trip.id}?workspace=v2&section=client`);
  const frame = page.frameLocator('iframe[title="Предпросмотр клиентской программы"]');
  await expect(frame.locator('[data-editor-field="trip-title"]')).toHaveText("Исходная поездка");
  const frameTop = (await page.locator('iframe[title="Предпросмотр клиентской программы"]').boundingBox())!.y;
  await frame.locator('[data-editor-field="trip-title"]').click();
  expect((await page.locator('iframe[title="Предпросмотр клиентской программы"]').boundingBox())!.y).toBe(frameTop);
  const title = page.getByRole("group", { name: "Редактирование: Название поездки для клиента" });
  await expect(title.getByLabel("Название поездки для клиента")).toBeFocused();
  await title.getByLabel("Название поездки для клиента").fill("Поездка для клиента");
  await frame.locator('[data-editor-field="trip-note"]').evaluate(element => (element as HTMLElement).click());
  await expect(title.getByLabel("Название поездки для клиента")).toHaveValue("Поездка для клиента");
  await expect(page.getByRole("button", { name: "Сохранить", exact: true })).toBeDisabled();
  await expect(frame.locator('[data-editor-field="trip-title"]')).toHaveText("Поездка для клиента");
  expect((await (await page.request.get(`/api/trips/${trip.id}`)).json() as TripDocument).client_title).toBe("Исходная поездка");
  expect((await (await page.request.get(publicPath)).json()).client_title).toBe("Исходная поездка");
  await title.getByRole("button", { name: "Сохранить поле" }).click();
  await expect(title).not.toBeVisible();

  await frame.locator('[data-editor-field="day-title"]').first().click();
  const day = page.getByRole("group", { name: "Редактирование: Название дня 1" });
  await day.getByLabel("Название дня 1").fill("Клиентский день");
  await expect(frame.locator('[data-editor-field="day-title"]').first()).toHaveText("Клиентский день");
  await day.getByRole("button", { name: "Сохранить поле" }).click();
  await expect(day).toBeHidden();
  const dayPhoto = frame.getByRole("button", { name: "Выбрать фото дня 1", exact: true });
  await expect(dayPhoto).toBeEnabled();
  await expect(dayPhoto).toHaveText("");
  const desktopViewport = page.viewportSize()!;
  await page.setViewportSize({ width: 820, height: 1180 });
  const evenPhoto = frame.getByRole("button", { name: "Выбрать фото дня 2", exact: true });
  const introOnLeft = frame.locator("#overview-day-2028-05-01 h3");
  const introOnRight = frame.locator("#overview-day-2028-05-02 h3");
  await expect.poll(async () => [
    (await dayPhoto.boundingBox())!.x > (await introOnLeft.boundingBox())!.x,
    (await evenPhoto.boundingBox())!.x < (await introOnRight.boundingBox())!.x,
  ]).toEqual([true, true]);
  await page.setViewportSize(desktopViewport);

  const slotBefore = (await dayPhoto.boundingBox())!;
  await dayPhoto.click();
  const photoPanel = page.getByRole("group", { name: "Редактирование: Фото дня 1" });
  await expect(photoPanel.getByText("Выбрать из галереи")).toBeVisible();
  await photoPanel.getByRole("button", { name: "Отменить изменение поля" }).click();
  await expect(photoPanel).toBeHidden();
  const slotAfter = (await dayPhoto.boundingBox())!;
  expect([slotAfter.width, slotAfter.height]).toEqual([slotBefore.width, slotBefore.height]);
  await dayPhoto.click();
  await photoPanel.getByText("Выбрать из галереи").click();
  await photoPanel.getByRole("button", { name: "Ночная панорама Шанхая с реки" }).click();
  await photoPanel.getByRole("button", { name: "Сохранить поле" }).click();
  await expect(frame.locator("#overview-day-2028-05-01").getByRole("button", { name: "Изменить фото дня" })).toBeVisible();

  await frame.getByRole("button", { name: "Изменить обложку" }).click();
  const cover = page.getByRole("group", { name: "Редактирование: Обложка" });
  await cover.getByText("Выбрать из галереи").click();
  const footer = cover.getByRole("button", { name: "Сохранить поле" });
  const geometry = await cover.evaluate(async panel => {
    const settle = () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const button = panel.querySelector<HTMLElement>('[aria-label="Сохранить поле"]')!;
    const body = panel.querySelector("details")!.parentElement!;
    const measure = () => {
      const outer = panel.getBoundingClientRect(), action = button.getBoundingClientRect();
      return { gap: outer.bottom - action.bottom, contained: action.top >= outer.top && action.bottom <= outer.bottom && action.left >= outer.left && action.right <= outer.right && action.top >= 0 && action.bottom <= window.innerHeight };
    };
    await settle();
    const before = measure();
    body.scrollTo(0, 1000);
    await settle();
    return { before, after: measure(), scrollTop: body.scrollTop };
  });
  expect(geometry.scrollTop).toBeGreaterThan(0);
  expect(geometry.before.contained && geometry.after.contained).toBe(true);
  expect(Math.abs(geometry.after.gap - geometry.before.gap)).toBeLessThan(1);
  await expect(footer).toBeInViewport();
  await cover.getByRole("button", { name: "Ночная панорама Шанхая с реки" }).click();
  await cover.getByRole("button", { name: "Сохранить поле" }).click();
  await expect.poll(async () => (await (await page.request.get(`/api/trips/${trip.id}`)).json() as TripDocument).cover_photo_id, { timeout: 20000 }).toBe("shanghai-night");
  await frame.getByRole("button", { name: "Изменить обложку" }).click();
  const imageBase64 = await page.evaluate(() => { const canvas = document.createElement("canvas"); canvas.width = 3; canvas.height = 2; canvas.getContext("2d")!.fillRect(0, 0, 3, 2); return canvas.toDataURL("image/png").split(",")[1]; });
  const uploadResponse = page.waitForResponse(response => response.url().endsWith(`/api/trips/${trip.id}/photos`) && response.request().method() === "POST");
  await cover.getByLabel("Загрузить фото (JPEG, PNG или WebP)").setInputFiles({ name: "cover.png", mimeType: "image/png", buffer: Buffer.from(imageBase64, "base64") });
  const uploaded = await uploadResponse;
  expect(uploaded.status()).toBe(201);
  const uploadedId = (await uploaded.json()).id as string;
  await cover.getByRole("button", { name: "Сохранить поле" }).click();
  await expect.poll(async () => (await (await page.request.get(`/api/trips/${trip.id}`)).json() as TripDocument).cover_photo_id, { timeout: 20000 }).toBe(uploadedId);

  await frame.getByRole("button", { name: "Практический план", exact: true }).click();
  await frame.locator('[data-editor-field="item-description"]').first().click();
  const description = page.getByRole("group", { name: "Редактирование: Описание события Музей" });
  await description.getByLabel("Описание события Музей").fill("Клиентское описание");
  await expect(frame.locator('[data-editor-field="item-description"]').first()).toContainText("Клиентское описание");
  await description.getByRole("button", { name: "Сохранить поле" }).click();
  await frame.locator('[data-editor-field="item-icon"]').first().click();
  const icon = page.getByRole("group", { name: "Редактирование: Иконка события Музей" });
  await icon.getByRole("button", { name: "Фото", exact: true }).click();
  await icon.getByRole("button", { name: "Сохранить поле" }).click();
  await expect.poll(async () => {
    const value = await (await page.request.get(`/api/trips/${trip.id}`)).json() as TripDocument;
    return [value.client_title, value.days[0].client_title, value.items[0].client_description, value.items[0].client_icon];
  }, { timeout: 20000 }).toEqual(["Поездка для клиента", "Клиентский день", "Клиентское описание", "camera"]);

  const anonymous = await browser.newContext({ baseURL: requirePlaywrightBaseURL(process.env.PLAYWRIGHT_BASE_URL) });
  try {
    const reader = await anonymous.newPage();
    const forbidden = await reader.request.get(`/api/trips/${trip.id}/public-preview?editor=true`);
    expect([401, 403, 404]).toContain(forbidden.status());
    const publicData = await (await reader.request.get(publicPath)).json();
    expect(publicData.client_title).toBe("Исходная поездка");
    expect(publicData.cover_photo_id).toBeNull();
    expect(JSON.stringify(publicData)).not.toMatch(/PRIVATE_CLIENT_E2E|37191|editor_id/);
    await reader.goto(`/trip/${token}`);
    await expect(reader.getByRole("heading", { name: "Исходная поездка" })).toBeVisible();
    await expect(reader.locator("#overview-day-2028-05-01 [class*='dayPhotoPlaceholder']")).toBeVisible();
    await expect(reader.getByRole("button", { name: "Выбрать фото дня 1", exact: true })).toHaveCount(0);
    expect(await reader.locator("[data-editor-field]").count()).toBe(0);
  } finally { await anonymous.close(); }

  await page.reload();
  await expect(frame.locator('[data-editor-field="trip-title"]')).toHaveText("Поездка для клиента");
  await expect(frame.locator('[data-editor-field="day-title"]').first()).toHaveText("Клиентский день");
  await frame.getByRole("button", { name: "Практический план", exact: true }).click();
  await expect(frame.locator('[data-editor-field="item-description"]').first()).toContainText("Клиентское описание");
});
