import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { EditorPreview } from "./editor-preview";
import { TripItinerary, type PublicItinerary } from "./trip-itinerary";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

test.each(["Intro\n\nAbout text", `${"Long introduction ".repeat(20)}\n\nAbout text`])("about text opens the shared note editor and keeps its own anchor", note => {
  const trip: PublicItinerary = { client_title: "Trip", client_note: note, start_date: "2028-01-01", end_date: "2028-01-01", participants: 2, days: [], general_items: [] };
  const send = vi.spyOn(window.parent, "postMessage");
  render(<EditorPreview initial={trip} ids={{ days: [], general_items: [] }} tripId="trip" photoBase="/photos" overviewMapSrc="/map" />);
  const about = document.querySelector<HTMLElement>("#about p")!;
  const intro = document.querySelector<HTMLElement>("[data-editor-field='trip-note']")!;
  vi.spyOn(intro, "getBoundingClientRect").mockReturnValue({ left: 1, top: 2, right: 3, bottom: 4 } as DOMRect);
  vi.spyOn(about, "getBoundingClientRect").mockReturnValue({ left: 10, top: 20, right: 30, bottom: 40 } as DOMRect);
  fireEvent.click(about);
  expect(send).toHaveBeenLastCalledWith(expect.objectContaining({ type: "travel-club:edit-field", field: "trip-note", rect: expect.objectContaining({ top: 20, bottom: 40 }) }), window.location.origin);
  fireEvent.scroll(window);
  expect(send).toHaveBeenLastCalledWith(expect.objectContaining({ type: "travel-club:field-position", field: "trip-note", rect: expect.objectContaining({ top: 20, bottom: 40 }) }), window.location.origin);
  fireEvent.resize(window);
  expect(send).toHaveBeenLastCalledWith(expect.objectContaining({ type: "travel-club:field-position", field: "trip-note", rect: expect.objectContaining({ top: 20, bottom: 40 }) }), window.location.origin);
  fireEvent.keyDown(about, { key: "Enter" });
  expect(send).toHaveBeenLastCalledWith(expect.objectContaining({ type: "travel-club:edit-field", field: "trip-note", rect: expect.objectContaining({ top: 20, bottom: 40 }) }), window.location.origin);
  fireEvent(window, new MessageEvent("message", { origin: window.location.origin, source: window.parent, data: { type: "travel-club:focus-field" } }));
  expect(about).toHaveFocus();
});

test("public about text retains its ordinary markup", () => {
  const trip: PublicItinerary = { client_title: "Trip", client_note: "Intro\n\nAbout text", start_date: "2028-01-01", end_date: "2028-01-01", participants: 2, days: [], general_items: [] };
  render(<TripItinerary trip={trip} />);
  const about = screen.getByText("About text");
  expect(about.tagName).toBe("P");
  expect(about).not.toHaveAttribute("data-editor-field");
  expect(about).not.toHaveAttribute("role");
  expect(about).not.toHaveAttribute("tabindex");
});

test("cover editor uses hero vertical bounds and the trigger horizontal position", () => {
  const trip: PublicItinerary = { client_title: "Trip", client_note: "", start_date: "2028-01-01", end_date: "2028-01-01", participants: 2, days: [], general_items: [] };
  const send = vi.spyOn(window.parent, "postMessage");
  render(<EditorPreview initial={trip} ids={{ days: [], general_items: [] }} tripId="trip" photoBase="/photos" overviewMapSrc="/map" />);
  const trigger = screen.getByRole("button", { name: "Изменить обложку" });
  vi.spyOn(trigger, "getBoundingClientRect").mockReturnValue({ left: 300, top: 20, right: 340, bottom: 50 } as DOMRect);
  vi.spyOn(trigger.closest("header")!, "getBoundingClientRect").mockReturnValue({ left: 0, top: 10, right: 500, bottom: 400 } as DOMRect);
  fireEvent.click(trigger);
  expect(send).toHaveBeenLastCalledWith(expect.objectContaining({ type: "travel-club:edit-field", rect: expect.objectContaining({ left: 300, top: 10, bottom: 400 }) }), window.location.origin);
  fireEvent.scroll(window);
  expect(send).toHaveBeenLastCalledWith(expect.objectContaining({ type: "travel-club:field-position", rect: expect.objectContaining({ left: 300, top: 10, bottom: 400 }) }), window.location.origin);
});
