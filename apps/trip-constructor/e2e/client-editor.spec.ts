import { recordSynthetic } from "./synthetic-fixture";
import { selectBrand } from "./brand-select";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { randomBytes } from "node:crypto";
import type { TripDocument } from "../src/lib/contracts";
import { newItem, newTrip } from "../src/lib/trip-ui";
import { tripInput } from "../src/lib/trips";
import { database } from "./test-database";
import { requirePlaywrightBaseURL } from "./isolation-guard";

const headers = { "X-Requested-With": "TravelClub" };
const login = `client-e2e-${randomBytes(6).toString("hex")}`;
const password = randomBytes(32).toString("base64url");
let cookies: Awaited<ReturnType<APIRequestContext["storageState"]>>["cookies"] = [];

test.beforeAll(async ({ playwright }) => {
  // The suite global setup verifies the disposable Compose project and database first.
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

test("client edits persist and the real preview matches an explicitly published snapshot", async ({ page, context, browser }) => {
  test.setTimeout(90000);
  await context.addCookies(cookies);
  const created = await page.request.post("/api/trips", { headers, data: { ...newTrip(), internal_title: "E2E редакция", start_date: "2028-05-01", end_date: "2028-05-02" } });
  expect(created.ok()).toBe(true);
  const trip = await created.json() as TripDocument;
  if (process.env.CONSTRUCTOR_UI_COMPARE_KEEP === "1") await recordSynthetic("client-editor.spec.ts", login, trip.id);
  const input = tripInput(trip);
  input.internal_note = "PRIVATE_CLIENT_E2E_TRIP";
  input.days[0].title = "Рабочее название дня";
  input.items = [{ ...newItem("activity", input.days[0], input.base_currency, input.start_date), title: "Рабочее название события", description: "Рабочее описание события", internal_note: "PRIVATE_CLIENT_E2E_ITEM", start_time: "10:00", end_time: "11:00", unit_price: "37191" }];
  const seeded = await page.request.put(`/api/trips/${trip.id}`, { headers, data: { ...input, version: trip.version } });
  expect(seeded.ok()).toBe(true);

  await page.goto(`/admin/trips/${trip.id}?workspace=v2&section=client`);
  const editor = page.getByRole("region", { name: "Клиентская редакция" });
  await editor.getByText("Настройки страницы", { exact: true }).click();
  await selectBrand(editor.getByRole("combobox", { name: "Цвет вступления" }), "forest");
  await expect.poll(async () => {
    const response = await page.request.get(`/api/trips/${trip.id}`);
    return response.ok() ? (await response.json() as TripDocument).client_intro_color : null;
  }, { timeout: 20000 }).toBe("forest");
  await editor.getByLabel("Изменить: Обложка").click();
  const coverEditor = editor.getByLabel("Изменить: Обложка").locator("xpath=..");
  const imageBase64 = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 3; canvas.height = 2;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#3c6954";
    context.fillRect(0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  const imageFile = { name: "synthetic-client-cover.png", mimeType: "image/png", buffer: Buffer.from(imageBase64, "base64") };
  const fileInput = coverEditor.getByLabel("Загрузить фото (JPEG, PNG или WebP)");
  const uploadResponsePromise = page.waitForResponse(response => response.url().endsWith(`/api/trips/${trip.id}/photos`) && response.request().method() === "POST");
  await fileInput.setInputFiles(imageFile);
  const uploadResponse = await uploadResponsePromise;
  expect(uploadResponse.status()).toBe(201);
  const uploadedPhotoId = (await uploadResponse.json()).id as string;
  expect(uploadedPhotoId).toMatch(/^upload-[0-9a-f]{32}$/);
  await expect.poll(async () => {
    const response = await page.request.get(`/api/trips/${trip.id}`);
    return response.ok() ? (await response.json() as TripDocument).cover_photo_id : null;
  }, { timeout: 20000 }).toBe(uploadedPhotoId);

  await page.route(`**/api/trips/${trip.id}/photos`, route => route.abort("failed"), { times: 1 });
  await fileInput.setInputFiles(imageFile);
  await expect(editor.getByRole("alert")).toContainText("Не удалось загрузить фото. Проверьте сеть и повторите загрузку.");
  await expect.poll(async () => {
    const response = await page.request.get(`/api/trips/${trip.id}`);
    return response.ok() ? (await response.json() as TripDocument).cover_photo_id : null;
  }, { timeout: 20000 }).toBe(uploadedPhotoId);

  await editor.getByLabel("Изменить: Название поездки для клиента").click();
  await editor.getByLabel("Название поездки для клиента", { exact: true }).fill("Поездка для клиента");
  await expect.poll(async () => {
    const response = await page.request.get(`/api/trips/${trip.id}`);
    if (!response.ok()) return null;
    const value = await response.json() as TripDocument;
    return { clientTitle: value.client_title, cover: value.cover_photo_id };
  }, { timeout: 20000 }).toEqual({ clientTitle: "Поездка для клиента", cover: uploadedPhotoId });
  await editor.getByLabel("Изменить: Вступление").click();
  await editor.getByLabel("Изменить: Вступление").locator("..").locator("textarea").fill("Вступление для клиента");
  await editor.getByLabel("Изменить: Название дня 1").click();
  await editor.getByLabel("Название дня 1", { exact: true }).fill("Клиентский день");
  await editor.getByLabel("Изменить: Описание события Рабочее название события").click();
  const description = editor.getByRole("textbox", { name: "Описание события Рабочее название события", exact: true });
  await expect(description).toHaveValue("Рабочее описание события");
  await description.fill("Временный текст");
  await editor.getByRole("button", { name: "Использовать исходное" }).last().click();
  await expect(description).toHaveValue("Рабочее описание события");
  await description.fill("Клиентское описание события");
  await editor.getByLabel("Изменить: Название события Рабочее название события").click();
  await editor.getByLabel("Название события Рабочее название события", { exact: true }).fill("Клиентское событие");
  await editor.getByLabel("Изменить иконку: Рабочее название события").click();
  await selectBrand(editor.getByRole("combobox", { name: "Иконка", exact: true }), "camera");
  const coverSelect = coverEditor.getByLabel("Обложка", { exact: true });
  if (!await coverSelect.isVisible()) await editor.getByLabel("Изменить: Обложка").click();
  await selectBrand(coverSelect, "shanghai-night");

  await expect(page.getByTestId("draft-status")).toContainText("На сервере", { timeout: 20000 });
  await expect.poll(async () => {
    const response = await page.request.get(`/api/trips/${trip.id}`);
    if (!response.ok()) return null;
    const value = await response.json() as TripDocument;
    return { description: value.items[0].client_description, icon: value.items[0].client_icon, cover: value.cover_photo_id };
  }, { timeout: 20000 }).toEqual({ description: "Клиентское описание события", icon: "camera", cover: "shanghai-night" });
  let stored = await (await page.request.get(`/api/trips/${trip.id}`)).json() as TripDocument;
  expect(stored.items[0]).toMatchObject({ title: "Рабочее название события", description: "Рабочее описание события", client_title: "Клиентское событие", client_description: "Клиентское описание события", client_icon: "camera" });
  expect(stored.days[0]).toMatchObject({ title: "Рабочее название дня", client_title: "Клиентский день" });
  expect(stored.cover_photo_id).toBe("shanghai-night");

  await page.reload();
  await expect(editor.getByLabel("Изменить: Название дня 1")).toContainText("Клиентский день");
  await expect(editor.getByLabel("Изменить: Описание события Рабочее название события")).toContainText("Клиентское описание события");
  const showPreview = editor.getByRole("button", { name: "Показать предпросмотр" });
  if (await showPreview.isVisible()) await showPreview.click();
  const preview = page.frameLocator('iframe[title="Предпросмотр клиентской программы"]');
  await expect(preview.getByRole("heading", { name: "Поездка для клиента" })).toBeVisible();
  await expect(preview.getByRole("heading", { name: "Клиентский день" })).toBeVisible();
  for (const [label, viewport] of [["Телефон", "phone"], ["Планшет", "tablet"], ["Компьютер", "desktop"]] as const) {
    await editor.getByRole("button", { name: label, exact: true }).click();
    await expect(page.locator('iframe[title="Предпросмотр клиентской программы"]')).toHaveAttribute("data-viewport", viewport);
    await expect(preview.getByRole("heading", { name: "Клиентский день" })).toBeVisible();
  }
  const newTabPromise = context.waitForEvent("page");
  await editor.getByRole("link", { name: "Открыть предпросмотр в новой вкладке" }).click();
  const previewTab = await newTabPromise;
  await expect(previewTab.getByRole("heading", { name: "Поездка для клиента" })).toBeVisible();
  await previewTab.close();
  await preview.getByRole("button", { name: "Практический план", exact: true }).click();
  await expect(preview.getByText("Клиентское описание события")).toBeVisible();
  const previewResponse = await page.request.get(`/api/trips/${trip.id}/public-preview?expected_version=${stored.version}`);
  expect(previewResponse.ok()).toBe(true);
  const previewData = await previewResponse.json();

  await page.getByRole("button", { name: "Опубликовать", exact: true }).click();
  const address = page.getByLabel("Ссылка для клиента", { exact: true });
  await expect(address).not.toHaveValue("");
  const url = await address.inputValue();
  const anonymous = await browser.newContext({ baseURL: requirePlaywrightBaseURL(process.env.PLAYWRIGHT_BASE_URL) });
  try {
    const reader = await anonymous.newPage();
    const forbiddenTrip = await reader.request.get(`/api/trips/${trip.id}`);
    expect([401, 403, 404]).toContain(forbiddenTrip.status());
    await reader.goto(`/admin/trips/${trip.id}`);
    await expect(reader).toHaveURL(/\/admin\/login(?:\?|$)/);
    expect(await reader.content()).not.toContain("PRIVATE_CLIENT_E2E_TRIP");
    const forbiddenPreview = await reader.request.get(`/api/trips/${trip.id}/public-preview?expected_version=${stored.version}`);
    expect([401, 403, 404]).toContain(forbiddenPreview.status());
    const privatePage = await reader.goto(`/trip/preview/${trip.id}?expected_version=${stored.version}`);
    expect(privatePage?.status()).toBe(404);
    await reader.goto(url).catch(() => { throw new Error("Не удалось открыть опубликованную программу."); });
    await expect(reader.getByRole("heading", { name: "Поездка для клиента" })).toBeVisible();
    await expect(reader.getByRole("heading", { name: "Клиентский день" })).toBeVisible();
    await reader.getByRole("button", { name: "Практический план", exact: true }).click();
    await expect(reader.getByText("Клиентское описание события")).toBeVisible();
    const publicPath = new URL(`/api/public/trips/${new URL(url).pathname.split("/").pop()}`, url).href;
    const publicGet = async (path: string) => reader.request.get(path).catch(() => { throw new Error("Не удалось получить опубликованную программу."); });
    const publicResponse = await publicGet(publicPath);
    expect(publicResponse.ok()).toBe(true);
    const published = await publicResponse.json();
    expect(published.client_title).toBe(previewData.client_title);
    expect(published.client_note).toBe(previewData.client_note);
    expect(published.cover_photo_id).toBe(previewData.cover_photo_id);
    expect(published.days).toEqual(previewData.days);
    for (const secret of ["PRIVATE_CLIENT_E2E_TRIP", "PRIVATE_CLIENT_E2E_ITEM", "37191"]) {
      expect(JSON.stringify(published)).not.toContain(secret);
      expect(await reader.content()).not.toContain(secret);
    }

    const intro = editor.getByLabel("Изменить: Вступление").locator("..").locator("textarea");
    if (!await intro.isVisible()) await editor.getByLabel("Изменить: Вступление").click();
    await intro.fill("Изменённое вступление");
    await expect.poll(async () => {
      const response = await page.request.get(`/api/trips/${trip.id}`);
      return response.ok() ? (await response.json() as TripDocument).client_note : "";
    }, { timeout: 20000 }).toBe("Изменённое вступление");
    stored = await (await page.request.get(`/api/trips/${trip.id}`)).json() as TripDocument;
    await expect(page.getByTestId("draft-status")).toContainText("На сервере", { timeout: 20000 });
    await reader.reload();
    await expect(reader.getByText("Вступление для клиента")).toBeVisible();
    await expect(preview.getByText("Изменённое вступление")).toBeVisible();
    await page.getByRole("button", { name: "Обновить публикацию" }).click();
    expect((await address.inputValue()) === url).toBe(true);
    await expect.poll(async () => {
      const response = await publicGet(publicPath);
      return response.ok() ? (await response.json()).client_note : "";
    }, { timeout: 20000 }).toBe("Изменённое вступление");
    const latestPreview = await page.request.get(`/api/trips/${trip.id}/public-preview?expected_version=${stored.version}`);
    expect(latestPreview.ok()).toBe(true);
    expect((await latestPreview.json()).client_note).toBe("Изменённое вступление");
    await page.getByRole("button", { name: "Заменить ссылку" }).click();
    await page.getByRole("button", { name: "Заменить", exact: true }).click();
    await expect.poll(async () => { const next = await address.inputValue(); return !!next && next !== url; }, { timeout: 20000 }).toBe(true);
    const rotated = await address.inputValue();
    const rotatedPath = new URL(`/api/public/trips/${new URL(rotated).pathname.split("/").pop()}`, rotated).href;
    expect((await publicGet(publicPath)).status()).toBe(404);
    expect((await publicGet(rotatedPath)).ok()).toBe(true);
    await page.getByRole("button", { name: "Отключить ссылку" }).click();
    await page.getByRole("button", { name: "Отключить", exact: true }).click();
    await expect.poll(async () => (await publicGet(rotatedPath)).status(), { timeout: 20000 }).toBe(404);
  } finally { await anonymous.close(); }
});
