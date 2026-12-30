import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { ItineraryUnavailable, TripItinerary, type PublicItinerary } from "../../trip-itinerary";
import { EditorPreview, type EditorIds } from "../../editor-preview";

export const dynamic = "force-dynamic";

const tripId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams?: Promise<{ expected_version?: string; editor?: string }> }) {
  const { id } = await params;
  if (!tripId.test(id)) notFound();

  const search = await searchParams;
  const version = search?.expected_version;
  const editing = search?.editor === "1";
  if (version !== undefined && !/^[1-9]\d*$/.test(version)) notFound();

  const session = (await cookies()).get("travel_session");
  if (!session?.value) notFound();

  let trip: PublicItinerary | null = null;
  let ids: EditorIds | null = null;
  try {
    const backend = process.env.BACKEND_URL ?? "http://127.0.0.1:8000";
    const query = new URLSearchParams();
    if (version) query.set("expected_version", version);
    if (editing) query.set("editor", "true");
    const response = await fetch(`${backend}/api/trips/${id}/public-preview?${query}`, {
      method: "GET", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(8000),
      headers: { Cookie: `travel_session=${encodeURIComponent(session.value)}` },
    });
    if (response.ok) {
      if (editing) { const result = await response.json() as { trip: PublicItinerary; editor_ids: EditorIds }; trip = result.trip; ids = result.editor_ids; }
      else trip = await response.json() as PublicItinerary;
    }
    else if (response.status !== 401 && response.status !== 404) throw new Error();
  } catch {
    return <ItineraryUnavailable />;
  }
  if (!trip) notFound();
  if (editing && ids) return <EditorPreview initial={trip} ids={ids} tripId={id} photoBase={`/api/trips/${id}/photos`} overviewMapSrc={`/api/trips/${id}/static-maps/overview/image`} />;
  return <TripItinerary trip={trip} photoBase={`/api/trips/${id}/photos`} overviewMapSrc={`/api/trips/${id}/static-maps/overview/image`} />;
}
