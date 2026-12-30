import { renderToStaticMarkup } from "react-dom/server";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { authApi } from "@/lib/api";
import { LoginForm } from "./login-form";

const { login, navigation } = vi.hoisted(() => ({
  login: vi.fn(),
  navigation: { replace: vi.fn(), refresh: vi.fn() },
}));
vi.mock("next/navigation", () => ({ useRouter: () => navigation }));
vi.mock("@/lib/api", () => ({ authApi: { login } }));
vi.mock("@/lib/draft-session", () => ({ announceDraftLogin: vi.fn(), closeDrafts: vi.fn() }));

afterEach(() => { cleanup(); vi.clearAllMocks(); });

test("server-rendered login form posts and keeps submit disabled until hydration", () => {
  const root = document.createElement("div");
  root.innerHTML = renderToStaticMarkup(<LoginForm />);
  expect(root.querySelector("form")).toHaveAttribute("method", "post");
  expect(root.querySelector('button[type="submit"]')).toBeDisabled();
});

test("hydrated form supports normal submit with synthetic credentials", async () => {
  login.mockResolvedValue({ id: "synthetic-user" });
  render(<LoginForm />);
  expect(screen.getByRole("button", { name: /Войти в кабинет/ })).toBeEnabled();
  fireEvent.change(screen.getByLabelText("Логин"), { target: { value: "synthetic-login" } });
  fireEvent.change(screen.getByLabelText("Пароль"), { target: { value: "synthetic-password" } });
  fireEvent.submit(screen.getByLabelText("Логин").closest("form")!);
  await waitFor(() => expect(authApi.login).toHaveBeenCalledWith("synthetic-login", "synthetic-password"));
  expect(navigation.replace).toHaveBeenCalledWith("/home");
});
