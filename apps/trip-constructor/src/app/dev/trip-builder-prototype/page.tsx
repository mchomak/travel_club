import { notFound } from "next/navigation";
import { DevicePreview } from "./device-preview";
import { Workspace } from "./workspace";

export default async function PrototypePage({ searchParams }: {
  searchParams: Promise<{ workspace?: string }>;
}) {
  if (process.env.NODE_ENV !== "development") notFound();
  return (await searchParams).workspace === "1" ? <Workspace /> : <DevicePreview />;
}
