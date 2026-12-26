import { expect, test } from "@playwright/test";

test("constructor install resources are public while the trip list requires login", async ({ request }) => {
  const manifestResponse = await request.get("/admin/constructor-pwa/manifest.webmanifest");
  expect(manifestResponse.status()).toBe(200);
  expect(manifestResponse.headers()["content-type"]).toContain("application/manifest+json");
  const manifest = await manifestResponse.json();
  expect(manifest.start_url).toBe("/admin/trips");
  expect(manifest.scope).toBe("/admin/");
  expect(manifest.display).toBe("standalone");
  for (const path of [...manifest.icons.map((icon: { src: string }) => icon.src), "/admin/constructor-pwa/apple-touch-icon.png"]) {
    const icon = await request.get(path);
    expect(icon.status()).toBe(200);
    expect(icon.headers()["content-type"]).toContain("image/png");
  }
  for (const path of [manifest.start_url, "/admin/trips/00000000-0000-4000-8000-000000000001?workspace=v2"]) {
    const privatePage = await request.get(path, { maxRedirects: 0 });
    expect(privatePage.status()).toBeGreaterThanOrEqual(300);
    expect(privatePage.status()).toBeLessThan(400);
    expect(privatePage.headers().location).toContain("/admin/login");
  }
  const login = await request.get("/admin/login");
  expect(await login.text()).toContain('/admin/constructor-pwa/manifest.webmanifest');
});
