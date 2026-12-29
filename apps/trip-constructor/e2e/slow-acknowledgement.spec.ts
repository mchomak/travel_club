import { expect, test } from "@playwright/test";
import { randomBytes } from "node:crypto";
import type { TripDocument } from "../src/lib/contracts";
import { newTrip } from "../src/lib/trip-ui";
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

test("editing and budget remain available during a 10-second acknowledgement delay", async ({ page }) => {
  test.setTimeout(60000);
  const created = await page.request.post("/api/trips", { headers, data: {
    ...newTrip(), internal_title: "Slow acknowledgement", start_date: "2026-10-01", end_date: "2026-10-05",
  } });
  expect(created.status()).toBe(201);
  const trip: TripDocument = await created.json();
  const path = `/api/trips/${trip.id}`;
  await page.goto(`/admin/trips/${trip.id}`);
  const nav = page.getByRole("navigation", { name: "\u0420\u0430\u0437\u0434\u0435\u043b\u044b \u043f\u043e\u0435\u0437\u0434\u043a\u0438" });
  await nav.getByRole("button", { name: "\u0411\u044e\u0434\u0436\u0435\u0442", exact: true }).click();
  const percent = page.getByLabel("\u041d\u0430\u0446\u0435\u043d\u043a\u0430, %", { exact: true });
  await expect(page.getByTestId("draft-status")).toContainText("\u041d\u0430 \u0441\u0435\u0440\u0432\u0435\u0440\u0435");
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  let committed!: () => void;
  const commit = new Promise<void>(resolve => { committed = resolve; });
  let first = true;
  await page.route(`**${path}?*`, async route => {
    if (route.request().method() !== "PUT" || !first) return route.continue();
    first = false;
    const response = await route.fetch();
    committed();
    await held;
    await route.fulfill({ response });
  });
  try {
    await percent.fill("11");
    await commit;
    await page.waitForTimeout(5000);
    await percent.fill("22");
    await expect(percent).toHaveValue("22");
    await nav.getByRole("button", { name: "\u0417\u0430\u043c\u0435\u0442\u043a\u0438" }).click();
    const note = page.getByLabel("\u0412\u043d\u0443\u0442\u0440\u0435\u043d\u043d\u044f\u044f \u0437\u0430\u043c\u0435\u0442\u043a\u0430 \u043f\u043e\u0435\u0437\u0434\u043a\u0438");
    await note.fill("Next edit during delay");
    await expect(note).toHaveValue("Next edit during delay");
    await page.waitForTimeout(5000);
    await nav.getByRole("button", { name: "\u0411\u044e\u0434\u0436\u0435\u0442", exact: true }).click();
    await expect(percent).toHaveValue("22");
  } finally { release(); }
  await expect(page.getByTestId("draft-status")).toContainText("\u041d\u0430 \u0441\u0435\u0440\u0432\u0435\u0440\u0435 \u00b7 v3", { timeout: 15000 });
  const saved = await (await page.request.get(path)).json() as TripDocument;
  expect(saved.pricing_percent).toBe("22.0000");
  expect(saved.internal_note).toBe("Next edit during delay");
});
