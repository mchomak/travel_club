import { SiteShell } from "@/components/public-site/site-shell";
import { ImageEditorProvider } from "../image-editor";
import { ExperimentHome } from "../experiment-home";
import { FrameLinks } from "./frame-links";

export default function Page() {
  return <SiteShell><ImageEditorProvider><FrameLinks /><ExperimentHome /></ImageEditorProvider></SiteShell>;
}
