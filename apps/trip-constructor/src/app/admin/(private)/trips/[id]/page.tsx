import { TripEditor } from "@/components/trips/trip-editor";
export default async function EditorPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ id }, search] = await Promise.all([params, searchParams]);
  return <TripEditor id={id} workspace={search.workspace === "v2"} />;
}
