import { afterEach, expect, test, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TripList } from "./trip-list";
import { TripProvider } from "./ui";
import { tripApi } from "@/lib/trips";
import { importDraftApi } from "@/lib/import-drafts";
import * as storage from "@/lib/draft-storage";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

test("shows the local queue beside the trip instead of presenting a stale calculation", async () => {
  vi.spyOn(tripApi, "list").mockResolvedValue([{ id: "one", internal_title: "Маршрут", start_date: "2027-01-01", end_date: "2027-01-02", participants: 2, base_currency: "RUB", status: "draft", countries: [], cities: [], cost_total: "100", client_price: "120", updated_at: "2027-01-01T00:00:00Z", version: 1 }]);
  vi.spyOn(importDraftApi, "list").mockResolvedValue([]);
  vi.spyOn(storage, "listDrafts").mockResolvedValue([{ id: "one", title: "Маршрут", openedAt: 1, pinned: false, pending: true }]);
  render(<TripProvider userId="test-user"><TripList /></TripProvider>);
  const notice = await screen.findByText(/Есть локальные изменения/);
  const article = notice.closest("article")!;
  expect(within(article).queryByText("Себестоимость")).not.toBeInTheDocument();
  expect(within(article).getByRole("link", { name: "Маршрут" })).toHaveAttribute("href", "/admin/trips/one?workspace=v2");
});

test("copy offers tasks and contacts as separate opt-in choices", async () => {
  vi.spyOn(tripApi, "list").mockResolvedValue([{ id: "one", internal_title: "Маршрут", start_date: "2027-01-01", end_date: "2027-01-02", participants: 2, base_currency: "RUB", status: "draft", countries: [], cities: [], cost_total: "100", client_price: "120", updated_at: "2027-01-01T00:00:00Z", version: 1 }]);
  vi.spyOn(importDraftApi, "list").mockResolvedValue([]);
  vi.spyOn(storage, "listDrafts").mockResolvedValue([]);
  const user = userEvent.setup();
  render(<TripProvider userId="test-user"><TripList /></TripProvider>);
  await user.click(await screen.findByRole("button", { name: "Копировать" }));
  const dialog = screen.getByRole("dialog", { name: "Копировать поездку?" });
  expect(within(dialog).getByRole("checkbox", { name: "Копировать задачи как невыполненные" })).not.toBeChecked();
  expect(within(dialog).getByRole("checkbox", { name: "Копировать контакты" })).not.toBeChecked();
});
