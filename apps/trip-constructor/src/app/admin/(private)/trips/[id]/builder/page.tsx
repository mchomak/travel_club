import { redirect } from "next/navigation";

export default async function BuilderPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ id }, search] = await Promise.all([params, searchParams]);
  const sections: Record<string, string> = { "1": "calendar", "2": "calendar", "3": "calendar", "4": "day", "5": "budget", "6": "review" };
  const step = typeof search.step === "string" ? search.step : "";
  const query = new URLSearchParams({ section: sections[step] ?? "calendar" });
  if (step === "1") query.set("panel", "settings");
  if (typeof search.day === "string" && search.day.length <= 128) query.set("day", search.day);
  redirect(`/admin/trips/${encodeURIComponent(id)}?${query}`);
}
