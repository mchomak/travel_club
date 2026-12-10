import type { Metadata } from "next";
import { websiteHomeMetadata } from "@/components/website-home/website-experience";
import { ExperimentHome } from "../test_3/experiment-home";
import { ImageEditorProvider } from "../test_3/image-editor";

export const metadata: Metadata = {
  ...websiteHomeMetadata,
  robots: { index: true, follow: true },
  alternates: { canonical: "/" },
};

export default function HomePage() {
  return <ImageEditorProvider><ExperimentHome /></ImageEditorProvider>;
}
