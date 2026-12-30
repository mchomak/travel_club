import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { emptyDay } from "@/lib/trip-ui";
import { DayNavigation } from "./day-navigation";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

test("reveals the selected date by scrolling only the date navigation", () => {
  const days = [emptyDay("2026-10-01"), emptyDay("2026-10-02")];
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    return (this.tagName === "NAV" ? { left: 0, right: 100 } : { left: 120, right: 160 }) as DOMRect;
  });
  const scroll = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  render(<DayNavigation days={days} dayId={days[1].id} onDayChange={vi.fn()} />);
  expect(screen.getByRole("navigation", { name: "Дни поездки" }).scrollLeft).toBe(60);
  expect(scroll).not.toHaveBeenCalled();
});
