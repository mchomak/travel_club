import { fireEvent, render, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import Page from "./page";

const token = "a".repeat(43);
const trip = {
  media_revision: "11111111-1111-4111-8111-111111111111",
  client_title: "Маршрут", start_date: "2026-11-20", end_date: "2026-11-20", participants: 2, client_note: "",
  days: [{ date: "2026-11-20", city: "Токио", country: "Япония", place: "", title: "", client_note: "", items: [] }], general_items: [],
  overview_map: { width: 800, height: 500, labels: ["Токио", "Киото", "Токио"] },
};
afterEach(() => vi.unstubAllGlobals());

test("shows the protected overview map with its ordered labels and falls back on error", async () => {
  const fetcher = vi.fn().mockResolvedValue(Response.json(trip));
  vi.stubGlobal("fetch", fetcher);
  const view = within(render(await Page({ params: Promise.resolve({ token }) })).container);
  const image = view.getByRole("img", { name: "Карта маршрута: Токио — Киото — Токио" });
  expect(new URL(image.getAttribute("src")!, "http://localhost:3000").pathname).toBe(`/api/public/trips/${token}/static-maps/overview/image`);
  expect(new URL(image.getAttribute("src")!, "http://localhost:3000").searchParams.get("revision")).toBe(trip.media_revision);
  expect(image).toHaveAttribute("width", "800");
  expect(image).toHaveAttribute("height", "500");
  expect(view.getByText("Токио — Киото — Токио")).toBeVisible();
  fireEvent.error(image);
  expect(view.queryByRole("img", { name: /Карта маршрута/ })).not.toBeInTheDocument();
  expect(view.getByText("Япония")).toBeVisible();
  expect(fetcher).toHaveBeenCalledTimes(1);
});

test("omits the image when metadata is unavailable", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ ...trip, overview_map: null })));
  const view = within(render(await Page({ params: Promise.resolve({ token }) })).container);
  expect(view.queryByRole("img", { name: /Карта маршрута/ })).not.toBeInTheDocument();
  expect(view.getByText("Япония")).toBeVisible();
});

test("keeps the detailed map available when only event geography remains after an image failure", async () => {
  const day = {
    ...trip.days[0], city: "", country: "",
    items: [{ type: "activity", title: "Сад", map_place: { name: "Сад", latitude: 35.68, longitude: 139.76 } }],
  };
  const fetcher = vi.fn().mockResolvedValue(Response.json({ ...trip, days: [day] }));
  vi.stubGlobal("fetch", fetcher);
  const view = within(render(await Page({ params: Promise.resolve({ token }) })).container);
  fireEvent.error(view.getByRole("img", { name: /Карта маршрута/ }));
  expect(view.getByRole("button", { name: "Подробная карта" })).toBeVisible();
  expect(fetcher).toHaveBeenCalledTimes(1);
});

test("removes the geography column when the map fails and days have no geography", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
    ...trip, days: [{ ...trip.days[0], city: "", country: "" }],
  })));
  const { container } = render(await Page({ params: Promise.resolve({ token }) }));
  const view = within(container);
  fireEvent.error(view.getByRole("img", { name: /Карта маршрута/ }));
  expect(view.queryByRole("heading", { name: "География путешествия" })).not.toBeInTheDocument();
  expect(view.getByRole("heading", { name: "О путешествии" }).closest("section")).toHaveAttribute("data-geography", "false");
  expect(view.getByText("Описание путешествия пока не добавлено.")).toBeVisible();
});
