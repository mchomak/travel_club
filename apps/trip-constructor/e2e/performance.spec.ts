import { selectBrand } from "./brand-select";
import { expect, test } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { writeFile } from "node:fs/promises";
import type { TripDocument } from "../src/lib/contracts";
import { newTrip } from "../src/lib/trip-ui";
import { formatMoney } from "../src/lib/trip-ui";
import { calculateTrip } from "../src/lib/pricing";
import { tripInput } from "../src/lib/trips";
import { database } from "./test-database";
import { performanceTrip } from "./performance-fixture";

// Opt in explicitly; the suite global setup still enforces disposable database isolation.
test.skip(process.env.CONSTRUCTOR_PERFORMANCE !== "1", "Set CONSTRUCTOR_PERFORMANCE=1 for the synthetic measurement.");
test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true });
const headers = { "X-Requested-With": "TravelClub" };
const login = `perf-${randomBytes(6).toString("hex")}`;
const password = randomBytes(32).toString("base64url");
function databaseSnapshot(id: string) {
  return JSON.parse(database(`
import json, sys
from sqlalchemy import text
from app.db import SessionLocal
p = json.load(sys.stdin)
with SessionLocal() as db:
    rows = {}
    for table in ('trip_days', 'trip_items'):
        rows[table] = dict(db.execute(text(f'SELECT id::text, xmin::text FROM {table} WHERE trip_id = :id'), {'id': p['id']}).all())
    revision = db.execute(text('SELECT count(*), coalesce(sum(pg_column_size(data)), 0) FROM trip_revisions WHERE trip_id = :id'), {'id': p['id']}).one()
    print(json.dumps({'rows': rows, 'revisionCount': revision[0], 'revisionBytes': revision[1]}))
`, { id })) as { rows: Record<string, Record<string, string>>; revisionCount: number; revisionBytes: number };
}

test.beforeAll(() => {
  database("import json,sys; from app.db import SessionLocal; from app.bootstrap import create_admin; p=json.load(sys.stdin); db=SessionLocal(); create_admin(db,p['login'],p['password']); db.close()", { login, password });
});
test.afterAll(() => {
  database("import json,sys; from sqlalchemy import select,delete; from app.db import SessionLocal; from app.models import User,Trip,LoginAttempt; p=json.load(sys.stdin); db=SessionLocal(); user=db.scalar(select(User).where(User.login==p['login'])); db.execute(delete(Trip).where(Trip.created_by==user.id)) if user else None; db.delete(user) if user else None; db.execute(delete(LoginAttempt).where(LoginAttempt.login==p['login'])); db.commit(); db.close()", { login });
});

test("30 days / 300 events: record rendering and full-document traffic", async ({ page }, testInfo) => {
  test.setTimeout(180000);
  expect((await page.request.post("/api/auth/login", { headers, data: { login, password } })).ok()).toBe(true);
  const created = await page.request.post("/api/trips", { headers, data: { ...newTrip(), internal_title: "Synthetic performance", start_date: "2028-05-01", end_date: "2028-05-30" } });
  expect(created.ok()).toBe(true);
  const trip = await created.json() as TripDocument;
  const seeded = await page.request.put(`/api/trips/${trip.id}`, { headers, data: { ...performanceTrip(trip), version: trip.version } });
  expect(seeded.ok(), await seeded.text()).toBe(true);
  const stored = await seeded.json() as TripDocument;
  expect(stored.days).toHaveLength(30);
  expect(stored.items).toHaveLength(300);
  const before = databaseSnapshot(trip.id);

  const path = `/api/trips/${trip.id}`;
  const network: { method: string; bytes: number; durationMs: number; status: number }[] = [];
  const samples: Record<string, number[]> = { input: [], section: [], panel: [], day: [], recalculation: [], localRecovery: [] };
  page.on("requestfinished", async request => {
    if (new URL(request.url()).pathname !== path || !["GET", "PUT"].includes(request.method())) return;
    const timing = request.timing();
    const response = await request.response();
    network.push({ method: request.method(), bytes: Buffer.byteLength(request.postData() ?? ""), durationMs: timing.responseEnd, status: response?.status() ?? 0 });
  });
  try {
  await page.goto(`/admin/trips/${trip.id}?section=notes`);
  const nav = page.getByRole("navigation", { name: "Разделы поездки" });
  await nav.getByRole("button", { name: "Заметки" }).click();
  const note = page.getByLabel("Внутренняя заметка поездки");
  await expect(note).toBeVisible();
  for (let i = -1; i < 20; i++) {
    let started = performance.now();
    const value = `Synthetic measurement ${i}`;
    await note.fill(value);
    await expect(note).toHaveValue(value);
    if (i >= 0) samples.input.push(performance.now() - started);
    started = performance.now();
    await nav.getByRole("button", { name: "Бюджет" }).click();
    await expect(page.getByRole("region", { name: "Бюджет поездки" })).toBeVisible();
    if (i >= 0) samples.section.push(performance.now() - started);
    await nav.getByRole("button", { name: "Заметки" }).click();
    await expect(note).toHaveValue(value);
  }
  await expect(page.getByTestId("draft-status")).toContainText("На сервере", { timeout: 30000 });
  const latest = await page.request.get(path);
  expect((await latest.json() as TripDocument).internal_note).toBe("Synthetic measurement 19");

  // Switch between two actual days and wait for the selected day and its marker.
  await nav.getByRole("button", { name: "Карта" }).click();
  const daySelect = page.getByRole("region", { name: "Карта дня" }).getByRole("combobox", { name: "День" });
  for (let i = -1; i < 20; i++) {
    const day = stored.days[(i + 2) % 2];
    const started = performance.now();
    await selectBrand(daySelect, day.id);
    await expect(daySelect.locator("..").locator("select")).toHaveValue(day.id);
    await expect(page.getByRole("list", { name: "Места дня" })).toContainText(`Synthetic place ${(i + 2) % 2 + 1}-1`);
    if (i >= 0) samples.day.push(performance.now() - started);
  }
  // Navigate from a known note to the day, then open and close its details panel.
  await nav.getByRole("button", { name: "Заметки" }).click();
  await page.getByLabel(`Внутренняя заметка дня ${stored.days[0].date}`).locator("..").getByRole("button", { name: "Перейти" }).click();
  for (let i = -1; i < 20; i++) {
    const started = performance.now();
    await page.getByRole("button", { name: "Детали дня" }).click();
    const panel = page.getByRole("dialog");
    await expect(panel.getByLabel("Внутренняя заметка")).toHaveValue("Synthetic day note 1");
    if (i >= 0) samples.panel.push(performance.now() - started);
    await panel.getByRole("button", { name: "Отмена" }).click();
  }

  await nav.getByRole("button", { name: "Бюджет" }).click();
  const budget = page.getByRole("region", { name: "Бюджет поездки" });
  const markup = budget.getByLabel("Наценка, %");
  for (let i = -1; i < 20; i++) {
    const value = String((i + 2) % 2 ? 10 : 20);
    const expected = formatMoney(calculateTrip({ ...tripInput(stored), pricing_percent: value }).client_price, stored.base_currency);
    const started = performance.now();
    await markup.fill(value);
    await expect(budget.getByText("Цена продажи группы", { exact: true }).locator("..").locator("strong")).toHaveText(expected);
    if (i >= 0) samples.recalculation.push(performance.now() - started);
  }
  await expect(page.getByTestId("draft-status")).toContainText("На сервере", { timeout: 30000 });

  // Hold writes offline, wait for the local checkpoint, then reload and observe the local value.
  await nav.getByRole("button", { name: "Заметки" }).click();
  await page.route(url => url.pathname === path, route => route.request().method() === "PUT" ? route.abort("failed") : route.continue());
  await note.fill("Synthetic local recovery");
  await expect(page.getByTestId("draft-status")).toContainText("На устройстве", { timeout: 30000 });
  const recoveryStart = performance.now();
  await page.reload();
  await nav.getByRole("button", { name: "Заметки" }).click();
  await expect(note).toHaveValue("Synthetic local recovery");
  samples.localRecovery.push(performance.now() - recoveryStart);
  await page.unrouteAll({ behavior: "wait" });
  } finally {
  const after = databaseSnapshot(trip.id);
  const changedRows = Object.fromEntries(Object.keys(before.rows).map(table => [table,
    Object.entries(after.rows[table]).filter(([id, xmin]) => before.rows[table][id] !== xmin).length,
  ]));
  const memory = await page.evaluate(() => (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? null).catch(() => null);
  const summary = Object.fromEntries(Object.entries(samples).map(([name, values]) => {
    const sorted = [...values].sort((a, b) => a - b);
    return [name, sorted.length === 20 ? { medianMs: (sorted[9] + sorted[10]) / 2, p95Ms: sorted[18] } : { incompleteSamples: sorted.length }];
  }));
  const report = { viewport: page.viewportSize(), browser: testInfo.project.name, samples, summary, network, memoryBytes: memory, database: { before, after, changedRows }, limitations: ["Input measures the filled control value, not an independently displayed draft state or paint; do not compare it with the edit-to-visible-state target. Recalculation measures an independently displayed updated price after changing markup.", "Local recovery includes reload and navigation with trip GET available; it is one observation and does not isolate local document read time or provide a warmed p95.", "Two GET or PUT observations do not support a p95 estimate.", "SQL write counts, recalculation invocation counts, heap growth over time and history memory size are unavailable."] };
  const reportPath = testInfo.outputPath("performance.json");
  await writeFile(reportPath, JSON.stringify(report, null, 2), "utf8");
  await testInfo.attach("performance.json", { path: reportPath, contentType: "application/json" });
  console.log(`Performance report: ${reportPath}\n${JSON.stringify({ summary, network, memoryBytes: memory, database: { changedRows, revisionCountBefore: before.revisionCount, revisionCountAfter: after.revisionCount, revisionBytesBefore: before.revisionBytes, revisionBytesAfter: after.revisionBytes }, limitations: report.limitations }, null, 2)}`);
  }
});
