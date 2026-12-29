import { redirect } from "next/navigation";
export default async function PreviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/admin/trips/${encodeURIComponent(id)}?section=client`);
}
