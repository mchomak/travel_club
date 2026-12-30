import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { tripApi } from "@/lib/trips";
import type { TripDocument } from "@/lib/contracts";
import { TripPreview } from "./preview";
import { TripProvider } from "./ui";
import * as draftSession from "@/lib/draft-session";
import * as recentDrafts from "./workspace/recent-drafts";

beforeEach(() => {
  vi.spyOn(tripApi, "get").mockResolvedValue({ id: "example", version: 3 } as TripDocument);
});

afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function mockLinkApi(initiallyActive: boolean) {
  let active = initiallyActive;
  const token = "a".repeat(43);
  const replacement = "b".repeat(43);
  let current = token;
  const fetcher = vi.fn(async (url: string, options: RequestInit) => {
    if (url === "/api/trips/example/public-link/rotate?expected_version=3" && options.method === "POST") {
      current = replacement;
      return Response.json({ token: current });
    }
    if (url !== `/api/trips/example/public-link${options.method ? "?expected_version=3" : ""}`) return new Response(null, { status: 404 });
    if (options.method === "POST") {
      active = true;
      return Response.json({ token: current });
    }
    if (options.method === "DELETE") {
      active = false;
      return new Response(null, { status: 204 });
    }
    return Response.json({ active, token: active ? current : null, published_version: active ? 3 : null, published_at: active ? "2026-12-01T12:00:00Z" : null, has_changes: active });
  });
  vi.stubGlobal("fetch", fetcher);
  render(<TripProvider><TripPreview id="example" /></TripProvider>);
  return { token, replacement, fetcher };
}

test("offers a private preview before a client link is issued", async () => {
  vi.stubEnv("NEXT_PUBLIC_WEBSITE_URL", undefined);
  const { fetcher } = mockLinkApi(false);
  expect(await screen.findByRole("button", { name: "Опубликовать" })).toBeVisible();
  const preview = screen.getByRole("link", { name: "Предпросмотр черновика" });
  expect(preview).toHaveAttribute("href", "http://localhost:3000/trip/preview/example?expected_version=3");
  expect(preview).toHaveAttribute("rel", "noopener noreferrer");
  expect(fetcher.mock.calls.some(([, options]) => options.method === "POST")).toBe(false);
});

test("keeps the issued link visible when map generation reports a warning", async () => {
  const user = userEvent.setup();
  const token = "a".repeat(43);
  let active = false;
  vi.stubGlobal("fetch", vi.fn(async (_url: string, options: RequestInit) => {
    if (options.method === "POST") { active = true; return Response.json({ token, map_warning: "Подтвердите выбранные остановки." }); }
    return Response.json({ active, token: active ? token : null });
  }));
  render(<TripProvider><TripPreview id="example" /></TripProvider>);
  await user.click(await screen.findByRole("button", { name: "Опубликовать" }));
  expect(await screen.findByRole("link", { name: "Открыть опубликованное" })).toBeVisible();
  expect(screen.getByRole("alert")).toHaveTextContent("Подтвердите выбранные остановки");
});

test("opens the private preview at the configured Website origin", async () => {
  vi.stubEnv("NEXT_PUBLIC_WEBSITE_URL", "http://localhost:3100");
  mockLinkApi(false);
  expect(await screen.findByRole("link", { name: "Предпросмотр черновика" })).toHaveAttribute(
    "href", "http://localhost:3100/trip/preview/example?expected_version=3",
  );
});

test("creates a link on request, opens the actual client URL, copies it and revokes access", async () => {
  const user = userEvent.setup();
  const { token } = mockLinkApi(false);
  await user.click(await screen.findByRole("button", { name: "Опубликовать" }));
  const href = new URL(`/trip/${token}`, window.location.origin).href;
  expect(await screen.findByRole("link", { name: "Открыть опубликованное" })).toHaveAttribute("href", href);
  await user.click(screen.getByRole("button", { name: "Скопировать ссылку" }));
  expect(await navigator.clipboard.readText()).toBe(href);
  await user.click(screen.getByRole("button", { name: "Отключить ссылку" }));
  await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Отключить" }));
  expect(await screen.findByRole("button", { name: "Опубликовать" })).toBeVisible();
  expect(screen.queryByRole("link", { name: "Открыть опубликованное" })).toBeNull();
});

test("opening management for an existing link preserves it until replacement is confirmed", async () => {
  const user = userEvent.setup();
  const { token, replacement, fetcher } = mockLinkApi(true);
  const preview = await screen.findByRole("link", { name: "Открыть опубликованное" });
  expect(preview).toHaveAttribute("href", new URL(`/trip/${token}`, window.location.origin).href);
  await user.click(await screen.findByRole("button", { name: "Заменить ссылку" }));
  const dialog = within(screen.getByRole("dialog"));
  expect(dialog.getByText(/Прежняя ссылка перестанет работать/)).toBeVisible();
  expect(fetcher.mock.calls.some(([, options]) => options.method === "POST")).toBe(false);
  await user.click(dialog.getByRole("button", { name: "Заменить" }));
  expect(await screen.findByDisplayValue(new URL(`/trip/${replacement}`, window.location.origin).href)).toBeVisible();
});

test("offers an explicit update for a changed publication", async () => {
  const user = userEvent.setup();
  const { fetcher } = mockLinkApi(true);
  expect(await screen.findByText(/Есть неопубликованные изменения/)).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Обновить публикацию" }));
  expect(fetcher.mock.calls.some(([url, options]) => url === "/api/trips/example/public-link?expected_version=3" && options.method === "POST")).toBe(true);
});

test("shows readiness blockers without losing the existing link", async () => {
  const user = userEvent.setup();
  const token = "a".repeat(43);
  vi.stubGlobal("fetch", vi.fn(async (_url: string, options: RequestInit) => options.method === "POST"
    ? Response.json({ code: "PUBLICATION_NOT_READY", message: "Проверьте поездку", details: { blockers: [{ message: "Укажите время события" }] } }, { status: 422 })
    : Response.json({ active: true, token, published_version: 2, published_at: null, has_changes: true })));
  render(<TripProvider><TripPreview id="example" /></TripProvider>);
  await user.click(await screen.findByRole("button", { name: "Обновить публикацию" }));
  expect(await screen.findByText("Укажите время события")).toBeVisible();
  expect(screen.getByRole("link", { name: "Открыть опубликованное" })).toBeVisible();
});

test("keeps the published link available but blocks publication while a draft or photo is pending", async () => {
  const token = "a".repeat(43);
  const fetcher = vi.fn(async () => Response.json({ active: true, token, published_version: 3, published_at: "2026-12-01T12:00:00Z", has_changes: true }));
  vi.stubGlobal("fetch", fetcher);
  render(<TripProvider><TripPreview id="example" embedded revision={3} blocked /></TripProvider>);
  expect(await screen.findByRole("link", { name: "Открыть опубликованное" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Обновить публикацию" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Заменить ссылку" })).toBeDisabled();
  expect(fetcher.mock.calls.length).toBe(1);
});

test("does not publish an edit made while the request is being prepared", async () => {
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  const snapshot = { draft: { client_title: "Первая версия" }, document: { version: 3 }, dirty: false, status: "saved", forms: {} };
  vi.spyOn(draftSession, "findDraft").mockReturnValue({ document: { version: 3 }, getSnapshot: () => snapshot } as unknown as draftSession.DraftSession);
  vi.spyOn(recentDrafts, "requireSynced").mockResolvedValue();
  vi.spyOn(QueryClient.prototype, "cancelQueries").mockImplementation(() => wait);
  const fetcher = vi.fn(async (_url: string, options: RequestInit) => options.method === "POST"
    ? Response.json({ token: "a".repeat(43) }) : Response.json({ active: false }));
  vi.stubGlobal("fetch", fetcher);
  render(<TripProvider userId="editor"><TripPreview id="example" embedded revision={3} /></TripProvider>);
  fireEvent.click(await screen.findByRole("button", { name: "Опубликовать" }));
  snapshot.draft.client_title = "Новая правка";
  release();
  expect(await screen.findByRole("alert")).toHaveTextContent("Черновик изменился во время подготовки");
  expect(fetcher.mock.calls.some(([, options]) => options.method === "POST")).toBe(false);
});
