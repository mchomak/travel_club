import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { TravelStories } from "./travel-stories";

describe("TravelStories", () => {
  it("switches layouts while retaining the three real story links", async () => {
    const user = userEvent.setup();
    render(<TravelStories />);
    expect(screen.getByRole("button", { name: /II —/ })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: /^I —/ }));
    expect(screen.getByRole("button", { name: /^I —/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getAllByRole("link", { name: /Читать историю/ }).map(link => link.getAttribute("href"))).toEqual(["/stories/china", "/stories/thailand", "/stories/madagascar"]);
    expect(screen.getByRole("link", { name: /Все истории/ })).toHaveAttribute("href", "/archive");
    expect(screen.getAllByRole("img")).toHaveLength(3);
  });
});
