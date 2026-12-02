import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { AdminNavigation } from "./admin-navigation";

vi.mock("next/navigation", () => ({ usePathname: () => "/admin/event-playground" }));
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

function viewport(wide: boolean) {
  vi.stubGlobal("matchMedia", vi.fn().mockReturnValue({ matches: wide, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
}

test("shows the playground navigation only in development", () => {
  viewport(true);
  vi.stubEnv("NODE_ENV", "development");
  const { rerender } = render(<AdminNavigation />);
  expect(screen.getByRole("link", { name: "Event Editor Playground" })).toHaveAttribute("href", "/admin/event-playground");
  expect(screen.getByRole("link", { name: "Event Editor Playground" })).toHaveAttribute("aria-current", "page");
  vi.stubEnv("NODE_ENV", "production");
  rerender(<AdminNavigation />);
  expect(screen.queryByRole("link", { name: "Event Editor Playground" })).not.toBeInTheDocument();
});

test("collapses and expands navigation while preserving accessible links", () => {
  viewport(true);
  render(<AdminNavigation />);
  const toggle = screen.getByRole("button", { name: "Свернуть меню" });
  expect(toggle).toHaveAttribute("aria-expanded", "true");
  fireEvent.click(toggle);
  expect(screen.getByRole("button", { name: "Развернуть меню" })).toHaveAttribute("aria-expanded", "false");
  expect(screen.getByRole("link", { name: "Поездки" })).toHaveAttribute("href", "/admin/trips");
  expect(screen.getByRole("link", { name: "Поездки" })).toHaveAttribute("title", "Поездки");
  fireEvent.click(screen.getByRole("button", { name: "Развернуть меню" }));
  expect(screen.getByRole("button", { name: "Свернуть меню" })).toHaveAttribute("aria-expanded", "true");
});

test("starts compact on a narrow viewport", () => {
  viewport(false);
  render(<AdminNavigation />);
  expect(screen.getByRole("button", { name: "Развернуть меню" })).toHaveAttribute("aria-expanded", "false");
});
