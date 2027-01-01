import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { Services } from "./services";

afterEach(cleanup);

it("presents three services and directs each request to the existing form", () => {
  render(<Services />);
  for (const name of ["Travel Consult", "Travel Design", "Travel Support"]) {
    expect(screen.getByRole("heading", { name })).toBeInTheDocument();
  }
  expect(screen.queryByText("Moscow Guide")).not.toBeInTheDocument();
  for (const [name, price] of [["Base", "7 000"], ["Plus", "15 000"], ["Global", "25 000"]]) {
    const plan = screen.getByRole("heading", { name }).closest("article");
    expect(plan).toHaveTextContent("от " + price + " ₽");
    expect(plan).toBeVisible();
  }
  for (const [name, href] of [
    ["Записаться на консультацию", "/start"],
    ["Создать маршрут", "/start?format=route"],
    ["Обсудить поддержку", "/start"],
    ["Помогите выбрать", "/start?format=undecided"],
  ]) expect(screen.getByRole("link", { name })).toHaveAttribute("href", href);
});
