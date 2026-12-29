import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

/** Records synthetic fixtures without persisting credentials or publication links. */
export async function recordSynthetic(label: string, login: string, tripId: string) {
  if (process.env.CONSTRUCTOR_UI_COMPARE_KEEP !== "1") throw new Error("CONSTRUCTOR_UI_COMPARE_KEEP=1 is required.");
  const directory = await mkdtemp(path.join(tmpdir(), "travel-club-final-fixture-"));
  await writeFile(path.join(directory, "synthetic-data.json"), JSON.stringify({ label, login, tripId,
    backendContainer: process.env.PLAYWRIGHT_BACKEND_CONTAINER, baseURL: process.env.PLAYWRIGHT_BASE_URL }, null, 2));
  console.info(`Synthetic fixture manifest: ${directory}`);
}
