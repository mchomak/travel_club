import { recordSynthetic } from "./synthetic-fixture";
import { expect, test } from "@playwright/test";
import { randomBytes } from "node:crypto";
import type { TripDocument } from "../src/lib/contracts";
import { newItem, newTrip } from "../src/lib/trip-ui";
import { tripInput } from "../src/lib/trips";
import { database } from "./test-database";

test.beforeAll(() => { if (process.env.CONSTRUCTOR_UI_COMPARE_KEEP !== "1") throw new Error("CONSTRUCTOR_UI_COMPARE_KEEP=1 is required."); });
const headers = { "X-Requested-With": "TravelClub" };
for (const delay of [5000, 10000]) {
  test(`the last edit and server cost survive a ${delay / 1000}s PUT acknowledgement`, async ({ page }) => {
    test.setTimeout(60000);
    const login = `data2-slow-${randomBytes(12).toString("hex")}`;
    const password = randomBytes(32).toString("base64url");
    database(`import json,sys\nfrom app.db import SessionLocal\nfrom app.bootstrap import create_admin\np=json.load(sys.stdin)\nwith SessionLocal() as db: create_admin(db,p['login'],p['password'])`, { login, password });
    expect((await page.request.post("/api/auth/login", { headers, data: { login, password } })).ok()).toBeTruthy();
    const created = await page.request.post("/api/trips", { headers, data: { ...newTrip(), internal_title: "DATA-2 slow", start_date: "2028-01-01", end_date: "2028-01-01" } });
    const trip: TripDocument = await created.json();
    await recordSynthetic("data-2-slow.spec.ts", login, trip.id);
    const path = `/api/trips/${trip.id}`;
    const item = { ...newItem("activity", trip.days[0], "RUB", trip.start_date), calculation_mode: "fixed", unit_price: "100", quantity: "1" };
    const seeded = await page.request.put(path, { headers, data: { ...tripInput(trip), version: trip.version, items: [item] } });
    expect(seeded.ok()).toBeTruthy();
    await page.goto(`/admin/trips/${trip.id}?section=budget`);
    const percent = page.getByLabel("Наценка, %", { exact: true });
    await expect(percent).toBeVisible();
    await expect(page.getByTestId("draft-status")).toContainText("На сервере");
    let commit!: () => void;
    const committed = new Promise<void>(resolve => { commit = resolve; });
    let writes = 0;
    await page.route(url => url.pathname === path, async route => {
      if (route.request().method() !== "PUT") return route.continue();
      writes++;
      if (writes !== 1) return route.continue();
      const response = await route.fetch();
      commit();
      await new Promise(resolve => setTimeout(resolve, delay));
      await route.fulfill({ response });
    });
    await percent.fill("11");
    await committed;
    await percent.fill("22");
    await expect(percent).toHaveValue("22");
    await expect(page.getByTestId("draft-status")).not.toContainText("На сервере");
    await expect(page.getByTestId("draft-status")).toContainText("На сервере", { timeout: delay + 20000 });
    const response = await page.request.get(path);
    expect(response.ok()).toBeTruthy();
    const saved: TripDocument = await response.json();
    expect(saved.pricing_percent).toBe("22.0000");
    expect(saved.calculation.cost_total).toBe("100.00");
    expect(saved.calculation.client_price).toBe("122.00");
    expect(writes).toBe(2);
  });
}
