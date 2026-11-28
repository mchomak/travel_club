import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { GeographicPoint } from "./geographic-point";

vi.mock("@/lib/use-maps-config", () => ({ useMapsConfig: () => ({ config: null }) }));
afterEach(cleanup);

const place = { name: "Музей", address: "Центр", latitude: 1, longitude: 2, provider: "manual" as const };

test.each([place, null])("place editor opens and closes without changing the map binding", async currentPlace => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  render(<GeographicPoint label="Место события" place={currentPlace} name="Музей" options={[]} onChange={onChange} />);
  const toggle = screen.getByRole("button", { expanded: false, name: "Изменить место" });
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  expect(document.getElementById(toggle.getAttribute("aria-controls")!)).not.toHaveAttribute("open");
  if (currentPlace) expect(screen.getByRole("link", { name: "Открыть на карте: Место события" })).toHaveAttribute("href", "https://www.google.com/maps/search/?api=1&query=1%2C2");
  await user.click(toggle);
  expect(toggle).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByRole("combobox", { name: "Выбрать: место события" })).toBeVisible();
  expect(screen.getByLabelText("Ссылка Google Maps")).toBeVisible();
  await user.click(toggle);
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  expect(document.getElementById(toggle.getAttribute("aria-controls")!)).not.toHaveAttribute("open");
  expect(onChange).not.toHaveBeenCalled();
});
