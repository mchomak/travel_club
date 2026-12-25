import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { newTrip, newItem, emptyDay } from "@/lib/trip-ui";
import { FormDraftContext, useRememberForm, type FormDraft } from "./form-drafts";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

test("a recovered title edit cannot silently replace a newer fare", () => {
  const day = emptyDay("2026-10-01");
  const item = { ...newItem("flight", day, "RUB", day.date), title: "Flight", unit_price: "100" };
  const draft = { ...newTrip(), items: [item], days: [day], rates: [] };
  const changed: FormDraft = { kind: "item", item: { ...item, title: "New title" }, rate: "", typeChosen: true };
  const write = vi.fn(), apply = vi.fn();
  function Edit() {
    const confirmApply = useRememberForm(true, changed);
    return <button onClick={() => { if (confirmApply()) apply(); }}>Apply</button>;
  }
  const view = render(<FormDraftContext.Provider value={{ write, draft }}><Edit /></FormDraftContext.Provider>);
  const recovered = write.mock.calls[0][0];
  view.unmount();
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  const updated = { ...draft, items: [{ ...item, unit_price: "250" }] };
  render(<FormDraftContext.Provider value={{ write, draft: updated, recovered }}><Edit /></FormDraftContext.Provider>);
  fireEvent.click(screen.getByText("Apply"));
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining("250"));
  expect(apply).not.toHaveBeenCalled();
  confirm.mockReturnValue(true);
  fireEvent.click(screen.getByText("Apply"));
  expect(apply).toHaveBeenCalledOnce();
});
