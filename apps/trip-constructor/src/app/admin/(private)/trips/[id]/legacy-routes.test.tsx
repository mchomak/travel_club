import { describe, expect, it, vi } from "vitest";
import BuilderPage from "./builder/page";
import PreviewPage from "./preview/page";

vi.mock("next/navigation", () => ({ redirect: (path: string) => { throw new Error(path); } }));

const params = Promise.resolve({ id: "trip-id" });

describe("legacy trip routes", () => {
  it.each([
    ["1", "calendar&panel=settings"], ["2", "calendar"], ["3", "calendar"],
    ["4", "day"], ["5", "budget"], ["6", "review"], ["unknown", "calendar"],
  ])("maps step %s to %s", async (step, target) => {
    await expect(BuilderPage({ params, searchParams: Promise.resolve({ step }) })).rejects.toThrow(`/admin/trips/trip-id?section=${target}`);
  });

  it("preserves a day for the workspace to validate against the trip", async () => {
    await expect(BuilderPage({ params, searchParams: Promise.resolve({ step: "4", day: "day-id" }) })).rejects.toThrow("/admin/trips/trip-id?section=day&day=day-id");
  });

  it("opens the client editor from the old preview", async () => {
    await expect(PreviewPage({ params })).rejects.toThrow("/admin/trips/trip-id?section=client");
  });
});
