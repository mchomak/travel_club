import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { Services } from "./services";

afterEach(cleanup);

it("presents four services and directs each request to the existing form", () => {
  render(<Services />);
  for (const name of ["Travel Consult", "Travel Design", "Travel Support", "Moscow Guide"]) {
    expect(screen.getByRole("heading", { name })).toBeInTheDocument();
  }
  for (const name of ["Base", "Plus", "Global"]) {
    expect(screen.getByRole("heading", { name })).toBeInTheDocument();
  }
  for (const [name, href] of [
    ["Записаться на консультацию", "/start"],
    ["Создать маршрут", "/start?format=route"],
    ["Обсудить поддержку", "/start"],
    ["Открыть Москву", "/start?format=moscow_guide"],
    ["Помогите выбрать", "/start?format=undecided"],
  ]) expect(screen.getByRole("link", { name })).toHaveAttribute("href", href);
});
