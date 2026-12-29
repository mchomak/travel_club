import { afterEach, expect, test, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useForm } from "react-hook-form";
import { Field, Modal } from "./ui";
import { BrandDate, BrandSelect } from "./brand-fields";

afterEach(cleanup);
test("calendar selects a leap date and respects its range", async () => {
  const onChange = vi.fn((event: React.ChangeEvent<HTMLInputElement>) => event.target.value);
  const user = userEvent.setup();
  render(<label>Начало<BrandDate value="2028-02-28" min="2028-02-28" max="2028-03-01" onChange={onChange} /></label>);
  await user.click(screen.getByRole("button", { name: "Открыть календарь" }));
  expect(screen.getByRole("button", { name: "27 февраля 2028" })).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "29 февраля 2028" }));
  expect(onChange).toHaveBeenCalledOnce();
  expect(onChange.mock.results[0].value).toBe("2028-02-29");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

test("dropdown selects with keyboard and skips disabled options", async () => {
  const onChange = vi.fn((event: React.ChangeEvent<HTMLSelectElement>) => event.target.value);
  const user = userEvent.setup();
  render(<BrandSelect aria-label="Валюта" defaultValue="RUB" onChange={onChange}><option value="RUB">Рубль</option><option value="USD" disabled>Доллар</option><option value="EUR">Евро</option></BrandSelect>);
  const select = screen.getByRole("combobox", { name: "Валюта" });
  await user.click(select);
  await user.keyboard("{ArrowDown}{Enter}");
  expect(onChange.mock.results[0].value).toBe("EUR");
  expect(select).toHaveFocus();
  expect(select).toHaveTextContent("Евро");
});


test("registered select commits the chosen value to the form", async () => {
  const user = userEvent.setup();
  const submit = vi.fn();
  function Form() {
    const { register, handleSubmit } = useForm<{ currency: string }>({ defaultValues: { currency: "RUB" } });
    return <form onSubmit={handleSubmit(submit)}><Field label="Валюта"><BrandSelect {...register("currency")}><option value="RUB">Рубль</option><option value="EUR">Евро</option></BrandSelect></Field><button type="submit">Сохранить</button></form>;
  }
  render(<Form />);
  await user.click(screen.getByRole("combobox", { name: "Валюта" }));
  await user.click(screen.getByRole("option", { name: "Евро" }));
  await user.click(screen.getByRole("button", { name: "Сохранить" }));
  expect(submit).toHaveBeenCalledWith({ currency: "EUR" }, expect.anything());
});

test("calendar moves by keyboard and Escape restores focus", async () => {
  const user = userEvent.setup();
  render(<BrandDate aria-label="Начало" defaultValue="2028-02-28" />);
  const trigger = screen.getByRole("button", { name: "Открыть календарь" });
  await user.click(trigger);
  expect(screen.getByRole("button", { name: "28 февраля 2028" })).toHaveFocus();
  await user.keyboard("{ArrowRight}");
  await waitFor(() => expect(screen.getByRole("button", { name: "29 февраля 2028" })).toHaveFocus());
  await user.keyboard("{Escape}");
  expect(trigger).toHaveFocus();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

test("registered calendar selection is submitted as an ISO date", async () => {
  const user = userEvent.setup();
  const submit = vi.fn();
  function Form() {
    const { register, handleSubmit } = useForm<{ date: string }>({ defaultValues: { date: "2028-02-28" } });
    return <form onSubmit={handleSubmit(submit)}><Field label="Начало"><BrandDate {...register("date")} /></Field><button type="submit">Сохранить</button></form>;
  }
  render(<Form />);
  await user.click(screen.getByRole("button", { name: "Открыть календарь" }));
  await user.click(screen.getByRole("button", { name: "29 февраля 2028" }));
  await user.click(screen.getByRole("button", { name: "Сохранить" }));
  expect(submit).toHaveBeenCalledWith({ date: "2028-02-29" }, expect.anything());
});

test("Escape closes the calendar before its parent dialog", async () => {
  const user = userEvent.setup();
  const close = vi.fn();
  render(<Modal title="Даты поездки" onClose={close}><BrandDate aria-label="Начало" defaultValue="2028-02-28" /><button type="button">Отмена</button></Modal>);
  await user.click(screen.getByRole("button", { name: "Открыть календарь" }));
  await user.keyboard("{Escape}");
  expect(close).not.toHaveBeenCalled();
  expect(screen.getByRole("dialog", { name: "Даты поездки" })).toBeVisible();
  expect(screen.queryByRole("dialog", { name: "Выбор даты" })).not.toBeInTheDocument();
  await user.keyboard("{Escape}");
  expect(close).toHaveBeenCalledOnce();
});

test("calendar supports choosing month and year and dismissing outside", async () => {
  const user = userEvent.setup();
  render(<><BrandDate aria-label="Начало" defaultValue="2028-02-28" /><button type="button">Снаружи</button></>);
  await user.click(screen.getByRole("button", { name: "Открыть календарь" }));
  await user.click(screen.getByRole("combobox", { name: "Месяц" }));
  await user.click(screen.getByRole("option", { name: "март" }));
  const year = screen.getByRole("spinbutton", { name: "Год" });
  await user.clear(year);
  await user.type(year, "2029{Enter}");
  expect(screen.getByRole("button", { name: "1 марта 2029" })).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Снаружи" }));
  expect(screen.queryByRole("dialog", { name: "Выбор даты" })).not.toBeInTheDocument();
});

test("calendar displays its selected month and year at tablet width", async () => {
  const user = userEvent.setup();
  vi.stubGlobal("innerWidth", 820);
  render(<BrandDate aria-label="Начало" defaultValue="2028-05-01" />);
  await user.click(screen.getByRole("button", { name: "Открыть календарь" }));
  expect(screen.getByRole("combobox", { name: "Месяц" })).toHaveTextContent("май");
  expect(screen.getByRole("spinbutton", { name: "Год" })).toHaveValue(2028);
  vi.unstubAllGlobals();
});
