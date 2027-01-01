import { SiteHeader } from "@/components/public-site/site-header";
import { ImageEditorProvider } from "../image-editor";
import { ExperimentHome } from "../experiment-home";
import { FrameLinks } from "../../test_3/frame/frame-links";
import s from "../experiment-home.module.css";

export default function Page() {
  return <div id="top" className={s.site} data-public-site-shell>
    <a className={s.skip} href="#main">К содержимому</a>
    <SiteHeader />
    <ImageEditorProvider>
      <FrameLinks />
      <ExperimentHome />
    </ImageEditorProvider>
  </div>;
}
