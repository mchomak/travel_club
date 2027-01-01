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

test("moves a single highlight to the selected date in scrollable content", () => {
  const days = [emptyDay("2027-02-01"), emptyDay("2027-02-06")];
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    if (this.tagName === "NAV") return { left: 20, right: 220 } as DOMRect;
    const scrollLeft = this.parentElement?.scrollLeft ?? 0;
    const left = (this.textContent?.startsWith("1") ? 20 : 100) - scrollLeft;
    return { left, right: left + 72, width: 72 } as DOMRect;
  });
  const onDayChange = vi.fn();
  const { rerender } = render(<DayNavigation days={days} dayId={days[0].id} onDayChange={onDayChange} />);
  const nav = screen.getByRole("navigation");
  const highlight = nav.querySelector("[data-visible]");
  expect(highlight).toHaveStyle({ transform: "translateX(0px)", width: "72px" });

  nav.scrollLeft = 30;
  rerender(<DayNavigation days={days} dayId={days[1].id} onDayChange={onDayChange} />);
  expect(nav.querySelector("[data-visible]")).toBe(highlight);
  expect(highlight).toHaveStyle({ transform: "translateX(80px)", width: "72px" });
});
