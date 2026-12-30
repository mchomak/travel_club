import { expect, test, vi } from "vitest";

const { redirect } = vi.hoisted(() => ({ redirect: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect }));

import AdminPage from "./page";

test("admin entry redirects to the protected trips page", () => {
  AdminPage();

  expect(redirect).toHaveBeenCalledOnce();
  expect(redirect).toHaveBeenCalledWith("/admin/trips");
});
