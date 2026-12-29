import { recordSynthetic } from "./synthetic-fixture";
import { expect, test } from "@playwright/test";
import { randomBytes } from "node:crypto";
import type { TripDocument } from "../src/lib/contracts";
import { newTrip } from "../src/lib/trip-ui";
import { database } from "./test-database";

test.beforeAll(() => { if (process.env.CONSTRUCTOR_UI_COMPARE_KEEP !== "1") throw new Error("CONSTRUCTOR_UI_COMPARE_KEEP=1 is required."); });
const headers = { "X-Requested-With": "TravelClub" };
for (const status of [401, 403, 404]) {
  test(`access ${status} hides local edits and stops writes`, async ({ page }) => {
    const login = `data2-denial-${randomBytes(12).toString("hex")}`;
    const password = randomBytes(32).toString("base64url");
    database(`import json,sys\nfrom app.db import SessionLocal\nfrom app.bootstrap import create_admin\np=json.load(sys.stdin)\nwith SessionLocal() as db: create_admin(db,p['login'],p['password'])`, { login, password });
    expect((await page.request.post("/api/auth/login", { headers, data: { login, password } })).ok()).toBeTruthy();
    const created = await page.request.post("/api/trips", { headers, data: { ...newTrip(), internal_title: "DATA-2 access", start_date: "2028-01-01", end_date: "2028-01-01" } });
    expect(created.ok()).toBeTruthy();
    const trip: TripDocument = await created.json();
    await recordSynthetic("data-2-denial.spec.ts", login, trip.id);
    const path = `/api/trips/${trip.id}`;
    await page.goto(`/admin/trips/${trip.id}?section=notes`);
    const note = page.getByLabel("Внутренняя заметка поездки");
    await expect(note).toBeVisible();
    await page.route(url => url.pathname === path, route => route.request().method() === "PUT" ? route.abort("failed") : route.continue());
    const value = `Private local ${status}`;
    await note.fill(value);
    await expect(page.getByTestId("draft-status")).toContainText("На устройстве", { timeout: 15000 });
    await page.unrouteAll({ behavior: "wait" });
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    let writes = 0;
    await page.route(url => url.pathname === path, async route => {
      if (route.request().method() === "GET") { await held; return route.fulfill({ status, contentType: "application/json", body: "{}" }); }
      if (route.request().method() === "PUT") { writes++; return route.abort("failed"); }
      return route.continue();
    });
    try {
      await page.reload({ waitUntil: "commit" });
      await expect(note).toHaveValue(value, { timeout: 10000 });
      expect(writes).toBe(0);
      release();
      await expect(note).not.toBeVisible();
      await expect(page.getByRole("alert").filter({ hasText: /\u043b\u043e\u043a\u0430\u043b\u044c\u043d\u044b\u0435 \u043f\u0440\u0430\u0432\u043a\u0438/i })).toBeVisible();
      if (status === 401) await expect(page.getByRole("link", { name: "Войдите снова" })).toBeVisible();
      await page.waitForTimeout(2000);
      expect(writes).toBe(0);
    } finally { release(); void page.unrouteAll({ behavior: "ignoreErrors" }); }
  });
}

test("IndexedDB write failure warns and retry preserves the edit", async ({ page }) => {
  const login = `data2-quota-${randomBytes(12).toString("hex")}`;
  const password = randomBytes(32).toString("base64url");
  database(`import json,sys\nfrom app.db import SessionLocal\nfrom app.bootstrap import create_admin\np=json.load(sys.stdin)\nwith SessionLocal() as db: create_admin(db,p['login'],p['password'])`, { login, password });
  expect((await page.request.post("/api/auth/login", { headers, data: { login, password } })).ok()).toBeTruthy();
  const created = await page.request.post("/api/trips", { headers, data: { ...newTrip(), internal_title: "DATA-2 quota", start_date: "2028-01-01", end_date: "2028-01-01" } });
  expect(created.ok()).toBeTruthy();
  const trip: TripDocument = await created.json();
  await recordSynthetic("data-2-denial.spec.ts", login, trip.id);
  const path = `/api/trips/${trip.id}`;
  await page.goto(`/admin/trips/${trip.id}?section=notes`);
  const note = page.getByLabel("Внутренняя заметка поездки");
  await expect(note).toBeVisible();
  await expect(page.getByTestId("draft-status")).toContainText("На сервере");
  await page.evaluate(() => {
    const prototype = IDBObjectStore.prototype;
    const original = prototype.put;
    Object.assign(window, { restoreData2Put: () => { prototype.put = original; } });
    prototype.put = function () { throw new DOMException("Synthetic quota", "QuotaExceededError"); };
  });
  await note.fill("Quota recovery value");
  await expect(page.getByText(/Не удалось записать черновик на устройство/)).toBeVisible();
  await expect(note).toHaveValue("Quota recovery value");
  await page.evaluate(() => (window as unknown as { restoreData2Put: () => void }).restoreData2Put());
  await page.getByRole("button", { name: "Повторить запись и синхронизацию" }).click();
  await expect(page.getByTestId("draft-status")).toContainText("На сервере", { timeout: 15000 });
  const saved: TripDocument = await (await page.request.get(path)).json();
  expect(saved.internal_note).toBe("Quota recovery value");
});
