import { expect, test, type APIRequestContext } from "@playwright/test";
import { recordSynthetic } from "./synthetic-fixture";
import { randomBytes } from "node:crypto";
import type { CalculationMode, ItemInput, TripDocument } from "../src/lib/contracts";
import { newItem, newTrip } from "../src/lib/trip-ui";
import { tripInput } from "../src/lib/trips";
import { database } from "./test-database";
import { requirePlaywrightBaseURL } from "./isolation-guard";

const login = `budget-v2-${randomBytes(8).toString("hex")}`;
const password = randomBytes(32).toString("base64url");
const headers = { "X-Requested-With": "TravelClub" };
let cookies: Awaited<ReturnType<APIRequestContext["storageState"]>>["cookies"] = [];

test.beforeAll(async ({ playwright }) => {
  database("import json,sys; from app.db import SessionLocal; from app.bootstrap import create_admin; p=json.load(sys.stdin); db=SessionLocal(); create_admin(db,p['login'],p['password']); db.close()", { login, password });
  const context = await playwright.request.newContext({ baseURL: requirePlaywrightBaseURL(process.env.PLAYWRIGHT_BASE_URL) });
  try {
    const response = await context.post("/api/auth/login", { headers, data: { login, password } });
    expect(response.ok()).toBe(true);
    cookies = (await context.storageState()).cookies.filter(cookie => cookie.name === "travel_session");
    expect(cookies).toHaveLength(1);
  } finally { await context.dispose(); }
});

test.afterAll(() => {
  if (process.env.CONSTRUCTOR_UI_COMPARE_KEEP === "1") return;
  database("import json,sys; from sqlalchemy import select,delete; from app.db import SessionLocal; from app.models import User,Trip,LoginAttempt; p=json.load(sys.stdin); db=SessionLocal(); user=db.scalar(select(User).where(User.login==p['login'])); db.execute(delete(Trip).where(Trip.created_by==user.id)) if user else None; db.delete(user) if user else None; db.execute(delete(LoginAttempt).where(LoginAttempt.login==p['login'])); db.commit(); db.close()", { login });
});

test.use({ hasTouch: true, viewport: { width: 1180, height: 820 } });

test("seven pricing modes survive reload and budget edits reach the original event", async ({ page }, testInfo) => {
  test.setTimeout(120000);
  await page.context().addCookies(cookies);
  const created = await page.request.post("/api/trips", { headers, data: { ...newTrip(), internal_title: "E2E budget formulas", start_date: "2026-11-01", end_date: "2026-11-04", participants: 5 } });
  expect(created.ok(), await created.text()).toBe(true);
  const trip = await created.json() as TripDocument;
  if (process.env.CONSTRUCTOR_UI_COMPARE_KEEP === "1") await recordSynthetic("budget-v2.spec.ts", login, trip.id);
  const input = tripInput(trip);
  const cases: { mode: CalculationMode; amount: string; patch?: Partial<ItemInput> }[] = [
    { mode: "per_person", amount: "500.00" },
    { mode: "fixed", amount: "200.00", patch: { quantity: "2" } },
    { mode: "capacity", amount: "200.00", patch: { capacity: 4 } },
    { mode: "hotel", amount: "900.00", patch: { capacity: 2, check_in: "2026-11-01", check_out: "2026-11-04" } },
    { mode: "per_day", amount: "300.00", patch: { duration_days: 3 } },
    { mode: "per_person_per_day", amount: "1500.00", patch: { duration_days: 3 } },
    { mode: "manual", amount: "100.00" },
  ];
  input.items = cases.map(({ mode, patch }) => ({ ...newItem(mode === "hotel" ? "hotel" : "activity", input.days[0], "RUB", input.start_date), title: `Formula ${mode}`, calculation_mode: mode, unit_price: "100", ...patch }));
  const response = await page.request.put(`/api/trips/${trip.id}`, { headers, data: { ...input, version: trip.version } });
  expect(response.ok(), await response.text()).toBe(true);
  const persisted = await response.json() as TripDocument;
  for (const { mode, amount } of cases) {
    const item = persisted.items.find(entry => entry.calculation_mode === mode);
    expect(item?.normalized_amount, mode).toBe(amount);
  }
  expect(persisted.calculation.cost_total).toBe("3700.00");

  await page.goto(`/admin/trips/${trip.id}?workspace=v2&section=budget`);
  const budget = page.getByRole("region", { name: "Бюджет поездки" });
  await expect(budget).toContainText("3 700,00 RUB");
  for (const { mode, amount } of cases) {
    const item = budget.getByRole("button", { name: new RegExp(`Formula ${mode}\\b`) });
    await expect(item).toContainText(`${Number(amount).toLocaleString("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} RUB`);
  }
  await page.reload();
  await expect(budget).toContainText("3 700,00 RUB");
  if (process.env.PLAYWRIGHT_BUDGET_SCREENSHOTS) await page.screenshot({ path: testInfo.outputPath("budget-landscape.png") });
  const row = budget.getByRole("button", { name: /Formula capacity\b/ }).locator("..");
  await row.getByRole("button", { name: "Изменить цену" }).click();
  const dialog = page.getByRole("dialog");
  if (process.env.PLAYWRIGHT_BUDGET_SCREENSHOTS) {
    await page.waitForTimeout(600);
    await page.screenshot({ path: testInfo.outputPath("quick-landscape.png") });
    await page.setViewportSize({ width: 820, height: 1180 });
    await page.screenshot({ path: testInfo.outputPath("quick-portrait.png") });
  }
  await dialog.getByLabel("Цена за единицу").fill("150");
  await dialog.getByRole("button", { name: "Применить стоимость" }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.getByTestId("draft-status")).toContainText("На сервере", { timeout: 15000 });
  await expect(budget).toContainText("3 800,00 RUB");
  await page.reload();
  await expect(budget).toContainText("3 800,00 RUB");
  if (process.env.PLAYWRIGHT_BUDGET_SCREENSHOTS) await page.screenshot({ path: testInfo.outputPath("budget-portrait.png"), fullPage: true });
  const reopened = await page.request.get(`/api/trips/${trip.id}`);
  expect(reopened.ok()).toBe(true);
  const saved = await reopened.json() as TripDocument;
  expect(saved.items.find(item => item.calculation_mode === "capacity")).toMatchObject({ unit_price: "150.00", normalized_amount: "300.00" });
  await budget.getByRole("button", { name: /Formula capacity\b/ }).click();
  if (!await dialog.getByRole("combobox", { name: "Правило расчёта" }).isVisible()) await dialog.getByRole("tab", { name: "Стоимость" }).click();
  await expect(dialog.getByRole("combobox", { name: "Правило расчёта" }).locator("..").locator("select")).toHaveValue("capacity");
  await expect(dialog.locator('input[name="unit_price"]')).toHaveValue(/^150(?:\.00)?$/);
});
