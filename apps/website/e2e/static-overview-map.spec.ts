import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer, type Server } from "node:http";
import { expect, test } from "@playwright/test";

const token = "m".repeat(43);
const missingToken = "n".repeat(43);
const imagePath = `/api/public/trips/${token}/static-maps/overview/image`;
// A synthetic PNG, not a provider response or a real geographic map.
const png = readFileSync(new URL("./fixtures/static-map-synthetic.png", import.meta.url));
const trip = {
  client_title: "Тестовое путешествие", start_date: "2027-04-10", end_date: "2027-04-11", participants: 3,
  client_note: "Синтетический маршрут для проверки.", general_items: [],
  days: [
    { date: "2027-04-10", city: "Токио", country: "Япония", items: [{ type: "activity", title: "Сад", map_place: { name: "Сад", latitude: 35.68, longitude: 139.76 } }] },
    { date: "2027-04-11", city: "Киото", country: "Япония", items: [] },
  ],
  overview_map: { width: 800, height: 600, labels: ["Токио", "Киото"] },
};
let backend: Server;
let website: ChildProcess | undefined;
let fixtureRoot: string | undefined;
let websiteOrigin: string;
const unexpectedBackendRequests: string[] = [];

test.beforeAll(async () => {
  test.setTimeout(120_000);
  backend = createServer((request, response) => {
    if (request.method === "GET" && [token, missingToken].some(value => request.url === `/api/public/trips/${value}`)) {
      response.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ ...trip, overview_map: request.url?.includes(missingToken) ? null : trip.overview_map }));
      return;
    }
    unexpectedBackendRequests.push(`${request.method} ${request.url}`);
    response.writeHead(404).end();
  });
  await new Promise<void>((resolve, reject) => backend.once("error", reject).listen(0, "127.0.0.1", resolve));
  const backendAddress = backend.address();
  if (!backendAddress || typeof backendAddress === "string") throw new Error("Fixture backend did not bind to TCP");

  const websiteRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const repositoryRoot = path.resolve(websiteRoot, "../..");
  fixtureRoot = mkdtempSync(path.join(tmpdir(), "travel-club-static-map-"));
  const fixtureWebsite = path.join(fixtureRoot, "apps", "website");
  const fixtureShared = path.join(fixtureRoot, "shared");
  mkdirSync(fixtureWebsite, { recursive: true });
  mkdirSync(fixtureShared, { recursive: true });
  for (const name of ["src", "public", "next.config.ts", "tsconfig.json", "package.json"]) {
    cpSync(path.join(websiteRoot, name), path.join(fixtureWebsite, name), { recursive: true });
  }
  for (const name of ["website-products.json", "trip-photos.json"]) {
    cpSync(path.join(repositoryRoot, "shared", name), path.join(fixtureShared, name));
  }
  symlinkSync(path.join(websiteRoot, "node_modules"), path.join(fixtureWebsite, "node_modules"), "junction");

  // Allocate a loopback port and require our own Next child to report readiness.
  const reservation = createServer();
  await new Promise<void>((resolve, reject) => reservation.once("error", reject).listen(0, "127.0.0.1", resolve));
  const address = reservation.address();
  if (!address || typeof address === "string") throw new Error("Could not reserve a website port");
  const port = address.port;
  await new Promise<void>((resolve, reject) => reservation.close(error => error ? reject(error) : resolve()));
  websiteOrigin = `http://127.0.0.1:${port}`;
  const childEnv: NodeJS.ProcessEnv = { NODE_ENV: "development" };
  for (const name of ["PATH", "Path", "PATHEXT", "SystemRoot", "SYSTEMROOT", "WINDIR", "TEMP", "TMP", "HOME", "USERPROFILE"]) {
    if (process.env[name]) childEnv[name] = process.env[name];
  }
  childEnv.BACKEND_URL = `http://127.0.0.1:${backendAddress.port}`;
  childEnv.NEXT_PUBLIC_YANDEX_METRIKA_ENABLED = "false";
  childEnv.NEXT_TELEMETRY_DISABLED = "1";
  website = spawn(process.execPath, [path.join(websiteRoot, "node_modules", "next", "dist", "bin", "next"), "dev", "--webpack", "--hostname", "127.0.0.1", "--port", String(port)], {
    cwd: fixtureWebsite,
    env: childEnv,
    stdio: ["ignore", "pipe", "pipe"],
  });
  await new Promise<void>((resolve, reject) => {
    let output = "";
    const timer = setTimeout(() => reject(new Error(`Fixture Website did not start: ${output}`)), 90_000);
    website!.once("error", error => { clearTimeout(timer); reject(error); });
    website!.once("exit", code => { clearTimeout(timer); reject(new Error(`Fixture Website exited (${code}): ${output}`)); });
    const collect = (chunk: Buffer) => {
      output += chunk.toString();
      if (output.includes("Ready in")) { clearTimeout(timer); resolve(); }
    };
    website!.stdout!.on("data", collect);
    website!.stderr!.on("data", collect);
  });
});
test.afterAll(async () => {
  if (website?.pid && website.exitCode === null) {
    if (process.platform === "win32") execFileSync("taskkill", ["/PID", String(website.pid), "/T", "/F"]);
    else website.kill("SIGTERM");
  }
  if (backend?.listening) await new Promise<void>((resolve, reject) => backend.close(error => error ? reject(error) : resolve()));
  if (fixtureRoot) {
    const realTemp = realpathSync(tmpdir());
    const realFixture = realpathSync(fixtureRoot);
    if (path.dirname(realFixture).toLowerCase() !== realTemp.toLowerCase() || !path.basename(realFixture).startsWith("travel-club-static-map-")) {
      throw new Error("Refusing to remove a fixture outside the expected temporary directory");
    }
    const modulesLink = path.join(realFixture, "apps", "website", "node_modules");
    if (existsSync(modulesLink)) unlinkSync(modulesLink);
    rmSync(realFixture, { recursive: true });
  }
});

test("saved overview map and fallback use only synthetic data at responsive widths", async ({ page }, testInfo) => {
  const forbiddenRequests: string[] = [];
  let imageRequests = 0;
  let failImage = false;
  await page.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.hostname.endsWith("geoapify.com") || (url.pathname.includes("static-maps") && (request.method() !== "GET" || url.pathname !== imagePath))) {
      forbiddenRequests.push(`${request.method()} ${url.hostname}${url.pathname}`);
      await route.abort();
    } else if (url.pathname === imagePath) {
      imageRequests++;
      await route.fulfill(failImage ? { status: 404, body: "" } : { status: 200, contentType: "image/png", body: png });
    } else {
      await route.continue();
    }
  });

  for (const width of [1280, 1440, 1920, 768, 390]) {
    await page.setViewportSize({ width, height: width < 800 ? 844 : 900 });
    await page.goto(`${websiteOrigin}/trip/${token}`);
    const about = page.locator("#about");
    const image = about.getByRole("img", { name: "Карта маршрута: Токио — Киото" });
    await expect(image).toBeVisible();
    await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth > 0)).toBe(true);
    expect(await image.evaluate((element: HTMLImageElement) => new URL(element.currentSrc).origin)).toBe(new URL(page.url()).origin);
    await expect(about.getByText("Токио — Киото").first()).toBeVisible();
    await expect(about.getByRole("button", { name: "Подробная карта" })).toBeVisible();
    const dimensions = await page.evaluate(() => ({ viewport: document.documentElement.clientWidth, document: document.documentElement.scrollWidth, body: document.body.scrollWidth }));
    expect(dimensions.document).toBeLessThanOrEqual(dimensions.viewport);
    expect(dimensions.body).toBeLessThanOrEqual(dimensions.viewport);
    await about.scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath(`synthetic-overview-${width}.png`) });
  }
  await page.reload();
  await expect(page.locator("#about").getByRole("img", { name: /Карта маршрута/ })).toBeVisible();
  expect(imageRequests).toBe(6);

  failImage = true;
  await page.reload();
  await expect(page.locator("#about").getByRole("img", { name: /Карта маршрута/ })).toHaveCount(0);
  await expect(page.locator("#about").getByText("Токио — Киото")).toBeVisible();
  await expect(page.getByRole("button", { name: "Подробная карта" })).toBeVisible();
  const requestsAfterFailure = imageRequests;
  await page.goto(`${websiteOrigin}/trip/${missingToken}`);
  await expect(page.locator("#about").getByRole("img", { name: /Карта маршрута/ })).toHaveCount(0);
  await expect(page.locator("#about").getByText("Токио — Киото")).toBeVisible();
  expect(imageRequests).toBe(requestsAfterFailure);
  expect(forbiddenRequests).toEqual([]);
  expect(unexpectedBackendRequests).toEqual([]);
});
