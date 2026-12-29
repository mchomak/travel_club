import { recordSynthetic } from "./synthetic-fixture";
import { expect, test } from "@playwright/test";
import { randomBytes } from "node:crypto";
import type { TripDocument } from "../src/lib/contracts";
import { newTrip } from "../src/lib/trip-ui";
import { database } from "./test-database";
import { performanceTrip } from "./performance-fixture";

test.beforeAll(() => { if (process.env.CONSTRUCTOR_UI_COMPARE_KEEP !== "1") throw new Error("CONSTRUCTOR_UI_COMPARE_KEEP=1 is required."); });
const headers = { "X-Requested-With": "TravelClub" };

test("local 30-day document is visible after authentication while trip GET is held", async ({ page, browserName }) => {
  test.setTimeout(180000);
  const login = `data2-${randomBytes(12).toString("hex")}`;
  const password = randomBytes(32).toString("base64url");
  database(`import json,sys\nfrom app.db import SessionLocal\nfrom app.bootstrap import create_admin\np=json.load(sys.stdin)\nwith SessionLocal() as db: create_admin(db,p['login'],p['password'])`, { login, password });
  expect((await page.request.post("/api/auth/login", { headers, data: { login, password } })).ok()).toBeTruthy();
  const created = await page.request.post("/api/trips", { headers, data: {
    ...newTrip(), internal_title: "DATA-2 synthetic", start_date: "2028-05-01", end_date: "2028-05-30",
  } });
  expect(created.ok()).toBeTruthy();
  const trip: TripDocument = await created.json();
  await recordSynthetic("data-2-local-recovery.spec.ts", login, trip.id);
  const path = `/api/trips/${trip.id}`;
  const seeded = await page.request.put(path, { headers, data: { ...performanceTrip(trip), version: trip.version } });
  expect(seeded.ok()).toBeTruthy();
  const document: TripDocument = await seeded.json();
  expect(document.days).toHaveLength(30);
  expect(document.items).toHaveLength(300);
  await page.goto(`/admin/trips/${trip.id}?section=notes`);
  await page.getByRole("navigation", { name: "Разделы поездки" }).getByRole("button", { name: "Заметки" }).click();
  const note = page.getByLabel("Внутренняя заметка поездки");
  await expect(note).toBeVisible();
  await page.route(url => url.pathname === path, route => route.request().method() === "PUT" ? route.abort("failed") : route.continue());
  const value = "DATA-2 last local value";
  await note.fill(value);
  await expect(page.getByTestId("draft-status")).toContainText("На устройстве", { timeout: 30000 });
  await page.unrouteAll({ behavior: "wait" });

  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  let getResponses = 0;
  let getRequests = 0;
  let writesBeforeVerification = 0;
  let released = false;
  await page.route(url => url.pathname === path, async route => {
    if (route.request().method() === "GET") { getRequests++; await held; getResponses++; }
    if (route.request().method() === "PUT" && !released) { writesBeforeVerification++; return route.abort("failed"); }
    return route.continue();
  });
  const samples: number[] = [];
  const conservativeSamples: number[] = [];
  try {
    for (let i = -1; i < 20; i++) {
      await page.reload({ waitUntil: "commit", timeout: 10000 });
      // Authentication is verified separately; the local editor must not wait for trip GET.
      expect((await page.request.get("/api/auth/me")).ok()).toBe(true);
      await expect(note).toBeVisible({ timeout: 5000 });
      await expect(note).toHaveValue(value);
      await expect.poll(() => getRequests, { timeout: 5000 }).toBeGreaterThan(i + 1);
      expect(getResponses).toBe(0);
      expect(writesBeforeVerification).toBe(0);
      if (i >= 0) {
        const times = await page.evaluate(() => ({ sinceResponse: performance.now() - (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming).responseStart, sinceNavigation: performance.now() }));
        samples.push(times.sinceResponse);
        conservativeSamples.push(times.sinceNavigation);
      }
    }
    const ordered = [...samples].sort((a, b) => a - b);
    const conservative = [...conservativeSamples].sort((a, b) => a - b);
    console.log(JSON.stringify({ browserName, viewport: page.viewportSize(), samplesMs: samples, p95Ms: ordered[18], conservativeSamplesMs: conservativeSamples, conservativeP95Ms: conservative[18] }));
    expect(conservative[18]).toBeLessThanOrEqual(1000);
    released = true;
    release();
    await expect(page.getByTestId("draft-status")).toContainText("На сервере", { timeout: 30000 });
    await expect.poll(async () => {
      const response = await page.request.get(path);
      return response.ok() ? (await response.json() as TripDocument).internal_note : "";
    }, { timeout: 15000 }).toBe(value);
    await expect(note).toHaveValue(value);
  } finally {
    release();
    void page.unrouteAll({ behavior: "ignoreErrors" });
  }
});

