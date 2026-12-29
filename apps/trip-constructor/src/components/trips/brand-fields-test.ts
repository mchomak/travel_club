import { within } from "@testing-library/react";

/** Exercise branded dropdowns through the same controls as a user. */
export async function selectBrandOption(user: { click: (element: Element) => Promise<unknown>; selectOptions: (element: Element, value: string) => Promise<unknown> }, element: HTMLElement, value: string) {
  if (element instanceof HTMLSelectElement) return user.selectOptions(element, value);
  const native = element.parentElement?.querySelector("select");
  if (!native) throw new Error("Expected a select or branded dropdown");
  const index = Array.from(native.options).findIndex(option => option.value === value);
  if (index < 0) throw new Error(`Option ${value} was not found`);
  await user.click(element);
  const popup = document.getElementById(element.getAttribute("aria-controls") ?? "");
  if (!popup) throw new Error("Dropdown did not open");
  await user.click(within(popup).getAllByRole("option")[index]);
}
export function nativeSelect(element: HTMLElement): HTMLElement {
  return element.getAttribute("role") === "combobox" ? element.parentElement?.querySelector("select") ?? element : element;
}
