import { expect, test, type Page } from "@playwright/test";
import { randomBytes } from "node:crypto";
import type { TripDocument, TripRevision } from "../src/lib/contracts";
import { newItem, newTrip } from "../src/lib/trip-ui";
import { tripInput } from "../src/lib/trips";
import { requirePlaywrightBaseURL } from "./isolation-guard";
import { database } from "./test-database";

const headers = { "X-Requested-With": "TravelClub" };
let login = "";

test.beforeEach(async ({ page }) => {
  requirePlaywrightBaseURL(process.env.PLAYWRIGHT_BASE_URL);
  login = `fixture-draft-${randomBytes(12).toString("hex")}`;
  const password = randomBytes(32).toString("base64url");
  database(`
import json, sys
from app.db import SessionLocal
from app.bootstrap import create_admin
p = json.load(sys.stdin)
with SessionLocal() as db:
    create_admin(db, p["login"], p["password"])
`, { login, password });
  const response = await page.request.post("/api/auth/login", { headers, data: { login, password } });
  expect(response.ok()).toBe(true);
});

test.afterEach(() => {
  database(`
import json, sys
from sqlalchemy import select, delete
from app.db import SessionLocal
from app.models import User, Trip, LoginAttempt
login = json.load(sys.stdin)["login"]
with SessionLocal() as db:
    user = db.scalar(select(User).where(User.login == login))
    if user:
        db.execute(delete(Trip).where(Trip.created_by == user.id))
        db.delete(user)
    db.execute(delete(LoginAttempt).where(LoginAttempt.login == login))
    db.commit()
`, { login });
});

async function read(page: Page, path: string): Promise<TripDocument> {
  const response = await page.request.get(path);
  expect(response.ok()).toBe(true);
  return response.json();
}

test("two clients merge edits to different flights and choose server deletion over a later edit", async ({ page, playwright }) => {
  const created = await page.request.post("/api/trips", { headers, data: {
    ...newTrip(), internal_title: "Два редактора", start_date: "2026-10-01", end_date: "2026-10-05",
  } });
  expect(created.status()).toBe(201);
  const trip: TripDocument = await created.json();
  const path = `/api/trips/${trip.id}`;
  const flights = ["Вылет", "Возвращение"].map((title, i) => ({
    ...newItem("flight", trip.days[i], "RUB", trip.start_date),
    title, unit_price: "100", start_time: "10:00", end_time: "12:00",
  }));
  const seed = await page.request.put(path, { headers, data: {
    ...tripInput(trip), version: trip.version, items: flights,
  } });
  expect(seed.ok()).toBe(true);
  const other = await playwright.request.newContext({
    baseURL: requirePlaywrightBaseURL(process.env.PLAYWRIGHT_BASE_URL),
    storageState: await page.context().storageState(),
  });
  try {
    await page.goto(`/admin/trips/${trip.id}`);
    const indicator = page.getByTestId("draft-status");
    await expect(indicator).toContainText("На сервере · v2");
    const form = page.getByRole("dialog");
    for (const remove of [false, true]) {
      await page.getByRole("button", { name: /Открыть перелёт Вылет/ }).click();
      await form.locator("strong", { hasText: /^Стоимость$/ }).click();
      await form.getByLabel("Цена билета").fill(remove ? "175" : "150");
      const remote: TripDocument = await (await other.get(path)).json();
      const input = tripInput(remote);
      input.items = remove
        ? input.items.filter(item => item.id !== flights[0].id)
        : input.items.map(item => item.id === flights[1].id ? { ...item, title: "Возвращение вечером" } : item);
      const update = await other.put(path, { headers, data: { ...input, version: remote.version } });
      expect(update.ok()).toBe(true);
      await form.getByRole("button", { name: "Сохранить", exact: true }).click();
      if (!remove) {
        await expect(indicator).toContainText("На сервере · v4", { timeout: 10000 });
        const merged = await read(page, path);
        expect(merged.items.find(item => item.id === flights[0].id)).toMatchObject({
          title: "Вылет", unit_price: expect.stringMatching(/^150(?:\.0+)?$/),
        });
        expect(merged.items.find(item => item.id === flights[1].id)?.title).toBe("Возвращение вечером");
      }
    }
    await page.getByRole("button", { name: "Разрешить конфликт" }).click();
    const conflict = page.getByRole("dialog", { name: "Разрешить конфликт" });
    await expect(conflict).toContainText("Удалено");
    await expect(conflict).toContainText("175");
    await conflict.getByRole("button", { name: "Принять серверные изменения" }).click();
    await expect(indicator).toContainText("На сервере", { timeout: 10000 });
    await page.reload();
    await expect(indicator).toContainText("На сервере");
    expect((await read(page, path)).items.map(item => item.title)).toEqual(["Возвращение вечером"]);
  } finally {
    await other.dispose();
  }
});

for (const lost of [false, true]) {
  test(`edits B and C survive a ${lost ? "lost" : "delayed"} acknowledgement of committed A`, async ({ page }) => {
    const created = await page.request.post("/api/trips", { headers, data: {
      ...newTrip(), internal_title: "Очередь правок", start_date: "2026-10-01", end_date: "2026-10-05",
    } });
    expect(created.status()).toBe(201);
    const trip: TripDocument = await created.json();
    const path = `/api/trips/${trip.id}`;
    await page.goto(`/admin/trips/${trip.id}`);
    const budgetButton = page.getByRole("navigation", { name: "Разделы поездки" }).getByRole("button", { name: "Бюджет", exact: true });
    await budgetButton.click();
    const percent = page.getByLabel("Наценка, %", { exact: true });
    const indicator = page.getByTestId("draft-status");
    await expect(indicator).toContainText("На сервере");

    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    const writes: string[] = [];
    const requests: string[] = [];
    page.on("request", request => {
      const url = new URL(request.url());
      if (url.pathname === path) requests.push(request.method());
      if (url.pathname.startsWith(path + "/operations/")) requests.push("receipt");
    });
    await page.route(`**${path}?*`, async route => {
      if (route.request().method() !== "PUT") return route.continue();
      writes.push(route.request().postDataJSON().pricing_percent);
      if (writes.length !== 1) return route.continue();
      // Let PostgreSQL commit before withholding only the HTTP response.
      const response = await route.fetch();
      await held;
      if (lost) return route.abort("failed");
      await route.fulfill({ response });
    });

    try {
      await percent.fill("11");
      await expect.poll(async () => (await read(page, path)).version, { timeout: 10000 }).toBe(2);
      expect((await read(page, path)).pricing_percent).toBe("11.0000");
      await percent.fill("22");
      await percent.fill("33");
      await expect(indicator).toContainText("На устройстве");
      await expect(indicator).not.toContainText("На сервере");
      expect(writes).toEqual(["11"]);
    } finally {
      release();
    }
    await expect(indicator).toContainText("На сервере · v3", { timeout: 15000 });
    expect(writes).toEqual(["11", "33"]);
    if (lost) expect(requests.slice(requests.indexOf("PUT"))).toEqual(["PUT", "GET", "receipt", "PUT"]);
    const history: TripRevision[] = await (await page.request.get(path + "/history")).json();
    expect(history.map(row => row.trip_version)).toEqual([3, 2, 1]);
    await page.reload();
    await expect(indicator).toContainText("На сервере · v3");
    await budgetButton.click();
    await expect(percent).toHaveValue(/^33(?:\.0+)?$/);
    expect(await read(page, path)).toMatchObject({ version: 3, pricing_percent: "33.0000" });
    expect(await (await page.request.get(path + "/history")).json()).toEqual(history);
  });
}
