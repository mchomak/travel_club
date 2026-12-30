import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { EditorPreview } from "./editor-preview";
import type { PublicItinerary } from "./trip-itinerary";

vi.mock("./trip-itinerary", () => ({ TripItinerary: ({ trip }: { trip: PublicItinerary }) => <output>{trip.client_title} · {trip.days[0].title}</output> }));
afterEach(cleanup);

test("editor frame accepts draft values only from its same-origin parent", () => {
  const initial = { client_title: "Saved", client_note: "", cover_photo_id: null, client_background: null, client_intro_color: null, start_date: "2028-01-01", end_date: "2028-01-01", participants: 2, days: [{ date: "2028-01-01", title: "Day", country: "", city: "", place: "", client_note: "", items: [] }], general_items: [] } satisfies PublicItinerary;
  render(<EditorPreview initial={initial} ids={{ days: [{ id: "day", items: [] }], general_items: [] }} tripId="trip" photoBase="/photos" overviewMapSrc="/map" />);
  const draft = { client_title: "Draft", client_note: "", cover_photo_id: null, client_background: null, client_intro_color: null, days: [{ id: "day", title: "Changed", client_note: "", photo_id: null }], items: [] };
  act(() => { window.dispatchEvent(new MessageEvent("message", { origin: "https://untrusted.example", source: window.parent, data: { type: "travel-club:preview-draft", draft } })); });
  expect(screen.getByText("Saved · Day")).toBeInTheDocument();
  act(() => { window.dispatchEvent(new MessageEvent("message", { origin: window.location.origin, source: window.parent, data: { type: "travel-club:preview-draft", draft } })); });
  expect(screen.getByText("Draft · Changed")).toBeInTheDocument();
});
