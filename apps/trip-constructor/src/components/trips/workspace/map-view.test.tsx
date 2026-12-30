import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { emptyDay, newItem, newTrip } from "@/lib/trip-ui";
import { MapView } from "./map-view";

vi.mock("../map-canvas", () => ({ MapCanvas: ({ geometries }: { geometries: unknown[] }) => <div data-testid="canvas">{geometries.length}</div> }));
vi.mock("../day-route-map", () => ({ DayRouteMap: () => <div>Старый маршрут</div>, DayRouteBoundaries: () => <div>Настройки границ</div> }));
vi.mock("@/lib/use-maps-config", () => ({ useMapsConfig: () => ({ config: { maps_key: "test", routing_enabled: true }, error: null, retry: vi.fn() }) }));
vi.mock("./map-transfer-panel", () => ({ MapTransferPanel: ({ onGeometryChange }: { onGeometryChange: (geometry: { type: "LineString"; coordinates: number[][] } | null) => void }) => <button onClick={() => onGeometryChange({ type: "LineString", coordinates: [[1, 2], [3, 4]] })}>Выбрать линию</button> }));
afterEach(cleanup);

test("uses compact day navigation and selectable rows with an editing path", () => {
  const first = emptyDay("2028-02-01"), second = emptyDay("2028-02-02");
  const item = { ...newItem("activity", first, "RUB", first.date), title: "Прогулка", start_time: "10:00" };
  const trip = { ...newTrip(), start_date: first.date, end_date: second.date, days: [first, second], items: [item], rates: [] };
  const onDayChange = vi.fn(), onOpenItem = vi.fn(), onSelectItem = vi.fn();
  render(<MapView trip={trip} dayId={first.id} onChange={vi.fn()} onDayChange={onDayChange} onOpenItem={onOpenItem} onSelectItem={onSelectItem} selectedItemId={item.id} />);
  fireEvent.click(within(screen.getByRole("navigation", { name: "Дни поездки" })).getAllByRole("button")[1]);
  expect(onDayChange).toHaveBeenCalledWith(second.id);
  const row = within(screen.getByRole("list", { name: "Места дня" })).getByText("Прогулка").closest("li")!;
  const select = within(row).getByRole("button", { name: /Прогулка/ });
  expect(select).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(select);
  expect(onSelectItem).toHaveBeenCalledWith(item.id);
  fireEvent.click(within(row).getByRole("button", { name: "Указать место" }));
  expect(onOpenItem).toHaveBeenCalledWith(item.id);
  expect(screen.queryByRole("button", { name: "Открыть событие" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByText("Настроить границы дня"));
  expect(screen.getByText("Настройки границ")).toBeVisible();
});

test("opens an eligible leg and clears its selected geometry on day change", () => {
  const first = emptyDay("2028-02-01"), second = emptyDay("2028-02-02");
  const a = { ...newItem("activity", first, "RUB", first.date), title: "Музей", start_time: "10:00", map_place: { name: "Музей", latitude: 55, longitude: 37, address: "", provider: "manual" as const } };
  const b = { ...newItem("activity", first, "RUB", first.date), title: "Парк", start_time: "12:00", map_place: { name: "Парк", latitude: 56, longitude: 38, address: "", provider: "manual" as const } };
  const trip = { ...newTrip(), start_date: first.date, end_date: second.date, days: [first, second], items: [a, b], rates: [] };
  const props = { trip, onChange: vi.fn(), onDayChange: vi.fn() };
  const { rerender } = render(<MapView {...props} dayId={first.id} />);
  const route = screen.getByRole("button", { name: /Переезд.*Музей.*Парк/ });
  expect(route).toHaveTextContent("Оценить переезд");
  fireEvent.click(route);
  expect(route).toHaveTextContent("Скрыть расчёт");
  fireEvent.click(screen.getByText("Выбрать линию"));
  expect(screen.getByTestId("canvas")).toHaveTextContent("1");
  rerender(<MapView {...props} dayId={second.id} />);
  expect(screen.getByTestId("canvas")).toHaveTextContent("0");
  rerender(<MapView {...props} dayId={first.id} />);
  expect(screen.getByTestId("canvas")).toHaveTextContent("0");
});

test("offers new transfers only between events but retains saved boundary transfers", () => {
  const place = (name: string, latitude: number) => ({ name, latitude, longitude: 37, address: "", provider: "manual" as const });
  const day = { ...emptyDay("2028-02-01"), map_start: place("Отель", 54), map_end: place("Дом", 57) };
  const a = { ...newItem("activity", day, "RUB", day.date), title: "Музей", start_time: "10:00", map_place: place("Музей", 55) };
  const b = { ...newItem("activity", day, "RUB", day.date), title: "Парк", start_time: "12:00", map_place: place("Парк", 56) };
  const saved = { ...newItem("transfer", day, "RUB", day.date), title: "Трансфер из отеля", auto_transfer: { from_key: "day:start", to_key: `item:${a.id}:start`, mode: "drive" as const, duration_seconds: 600, source_signature: "old" } };
  const trip = { ...newTrip(), start_date: day.date, end_date: day.date, days: [day], items: [a, b], rates: [] };
  const props = { dayId: day.id, onChange: vi.fn(), onDayChange: vi.fn() };
  const { rerender } = render(<MapView {...props} trip={trip} />);
  expect(screen.queryByRole("button", { name: /Переезд.*Отель.*Музей/ })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Переезд.*Парк.*Дом/ })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: /Переезд.*Музей.*Парк/ })).toBeVisible();
  rerender(<MapView {...props} trip={{ ...trip, items: [a, b, saved] }} />);
  fireEvent.click(screen.getByRole("button", { name: /Переезд.*Отель.*Музей/ }));
  expect(screen.getByText("Выбрать линию")).toBeVisible();
});
