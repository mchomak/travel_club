import type { Metadata } from "next";
import { websiteHomeMetadata } from "@/components/website-home/website-experience";
import { WebsiteHome } from "@/components/website-home/current/website-home";
import { ImageEditorProvider } from "@/components/website-home/current/image-editor";

export const metadata: Metadata = {
  ...websiteHomeMetadata,
  robots: { index: true, follow: true },
  alternates: { canonical: "/" },
};

export default function HomePage() {
  return <ImageEditorProvider><WebsiteHome /></ImageEditorProvider>;
}
