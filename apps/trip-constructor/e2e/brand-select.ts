import { expect, type Locator } from "@playwright/test";

// Select through the visible control while checking the exact underlying value.
export async function selectBrand(control: Locator, value: string) {
  const native = control.locator("..").locator("select");
  const label = await native.locator("option").evaluateAll((options, selected) =>
    options.find(option => (option as HTMLOptionElement).value === selected)?.textContent?.trim(), value);
  if (!label) throw new Error(`BrandSelect option is unavailable: ${value}`);
  await control.click();
  await control.page().getByRole("option", { name: label, exact: true }).click();
  // Some category choices immediately advance the form and unmount the
  // selector. Remaining controls still expose their exact selected value.
  if (await control.count()) await expect(native).toHaveValue(value);
}
