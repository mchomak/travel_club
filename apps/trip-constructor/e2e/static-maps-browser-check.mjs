// Isolated component browser check: no application backend or external network.
import { createServer } from 'vite';
import { chromium, expect } from '@playwright/test';
import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const server = await createServer({
  root, configFile: false, envDir: false,
  resolve: { alias: { '@': path.join(root, 'src') } },
  server: { host: '127.0.0.1', port: 0, strictPort: false },
  plugins: [{ name: 'map-check-page', configureServer(vite) {
    vite.middlewares.use((req, res, next) => {
      if (req.url !== '/') return next();
      res.setHeader('Content-Type', 'text/html');
      res.end('<!doctype html><html lang="ru"><head><meta charset="utf-8"></head><body><main id="root" style="max-width: 900px; margin: 40px auto;"></main><script type="module" src="/e2e/static-maps-browser-fixture.tsx"></script></body></html>');
    });
  } }],
});
let browser;
try {
  await server.listen();
  const address = server.httpServer.address();
  const origin = `http://127.0.0.1:${address.port}`;
  browser = await chromium.launch({ env: Object.fromEntries(['PATH', 'SYSTEMROOT', 'TEMP', 'TMP', 'LOCALAPPDATA', 'USERPROFILE'].filter(key => process.env[key]).map(key => [key, process.env[key]])) });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const requests = [];
  const externalRequests = [];
  const candidate = { source_key: 'day:1:city', source_hash: 'synthetic-hash', label: 'Париж' };
  const initial = { status: 'missing', message: null, candidates: [candidate], stops: [], generated_at: null, size_bytes: null };
  const selected = { ...initial, stops: [{ ...candidate, confirmed: true }] };
  const current = { ...selected, status: 'current', generated_at: '2026-11-30T12:00:00Z', size_bytes: 1024 };
  let releaseGenerate;
  const generating = new Promise(resolve => { releaseGenerate = resolve; });
  await page.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) { externalRequests.push(request.url()); return route.abort(); }
    if (!url.pathname.startsWith('/api/')) return route.continue();
    requests.push(`${request.method()} ${url.pathname}`);
    if (url.pathname.endsWith('/search')) return route.fulfill({ json: { results: [{ name: 'Париж', address: 'Франция', confirmation: 'synthetic-proof' }] } });
    if (url.pathname.endsWith('/selection')) {
      expect(request.postDataJSON()).toEqual({ stops: [{ source_key: candidate.source_key, source_hash: candidate.source_hash, confirmation: 'synthetic-proof' }] });
      return route.fulfill({ json: selected });
    }
    if (url.pathname.endsWith('/generate')) { await generating; return route.fulfill({ json: current }); }
    if (url.pathname.endsWith('/image')) return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="#d9e9d5"/><path d="M80 450 Q400 50 720 150" fill="none" stroke="#34865a" stroke-width="8"/><circle cx="720" cy="150" r="15" fill="#a03636"/><text x="80" y="90" font-size="30">Synthetic map fixture</text></svg>' });
    if (url.pathname.endsWith('/overview')) return route.fulfill({ json: initial });
    return route.abort();
  });
  await page.goto(origin);
  expect(requests).toEqual([]);
  await page.getByText('Карты путешествия').click();
  await page.getByRole('button', { name: 'Добавить Париж' }).click();
  await expect(page.getByRole('button', { name: 'Сгенерировать карту' })).toBeDisabled();
  await page.getByRole('button', { name: 'Найти Париж' }).click();
  await page.getByRole('button', { name: 'Париж, Франция' }).click();
  await page.getByRole('button', { name: 'Сохранить остановки' }).click();
  await page.getByRole('button', { name: 'Сгенерировать карту' }).click();
  await expect(page.getByRole('button', { name: 'Выполняется…' })).toBeDisabled();
  releaseGenerate();
  await expect(page.getByText('Актуальна', { exact: true })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Обзорная карта: Париж' })).toBeVisible();
  await expect.poll(() => requests.length).toBe(5);
  await page.waitForTimeout(500);
  expect(requests).toEqual([
    'GET /api/trips/synthetic/static-maps/overview',
    'GET /api/trips/synthetic/static-maps/overview/search',
    'PUT /api/trips/synthetic/static-maps/overview/selection',
    'POST /api/trips/synthetic/static-maps/overview/generate',
    'GET /api/trips/synthetic/static-maps/overview/image',
  ]);
  expect(externalRequests).toEqual([]);
  const screenshotDir = await mkdtemp(path.join(os.tmpdir(), 'travel-club-static-maps-'));
  await page.screenshot({ path: path.join(screenshotDir, 'constructor-desktop.png'), fullPage: true });
  expect(externalRequests).toEqual([]);
  console.log(`Screenshot: ${path.join(screenshotDir, 'constructor-desktop.png')}`);
  console.log('PASS: isolated browser map flow, loading, result, and request counts');
} finally {
  await browser?.close();
  await server.close();
}
