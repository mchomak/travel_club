import { afterEach, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CommandMenu } from "./command-menu";

afterEach(cleanup);

test("commands close on selection and Escape and restore focus", async () => {
  const user = userEvent.setup();
  const action = vi.fn();
  render(<CommandMenu><button type="button" onClick={action}>Импорт</button></CommandMenu>);
  const trigger = screen.getByRole("button", { name: "Команды поездки" });
  await user.click(trigger);
  expect(screen.getByRole("button", { name: "Импорт" })).toBeVisible();
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("button", { name: "Импорт" })).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
  await user.click(trigger);
  await user.click(screen.getByRole("button", { name: "Импорт" }));
  expect(action).toHaveBeenCalledOnce();
  expect(trigger).toHaveFocus();
});

test("commands close on repeated activation and outside pointer", async () => {
  const user = userEvent.setup();
  render(<><CommandMenu><button type="button">Экспорт</button></CommandMenu><button type="button">Снаружи</button></>);
  const trigger = screen.getByRole("button", { name: "Команды поездки" });
  await user.click(trigger);
  await user.click(trigger);
  expect(trigger).toHaveAttribute("aria-expanded", "false");
  await user.click(trigger);
  await user.click(screen.getByRole("button", { name: "Снаружи" }));
  expect(trigger).toHaveAttribute("aria-expanded", "false");
});
