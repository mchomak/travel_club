import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { DocumentScrollbar } from "./document-scrollbar";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

test("mirrors document scrolling and supports keyboard control", () => {
  vi.spyOn(document.documentElement, "clientHeight", "get").mockReturnValue(500);
  vi.spyOn(document.documentElement, "scrollHeight", "get").mockReturnValue(1500);
  const scroll = vi.spyOn(window, "scrollBy").mockImplementation(() => {});
  render(<DocumentScrollbar />);
  const bar = screen.getByRole("scrollbar", { name: "Прокрутка страницы" });
  expect(bar).toHaveAttribute("aria-valuemax", "1000");
  expect(document.documentElement).toHaveClass("constructor-overlay-scrollbar");
  fireEvent.keyDown(bar, { key: "PageDown" });
  expect(scroll).toHaveBeenCalledWith(0, 500);
  cleanup();
  expect(document.documentElement).not.toHaveClass("constructor-overlay-scrollbar");
});
