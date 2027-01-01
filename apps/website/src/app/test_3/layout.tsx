import type { Metadata } from "next";
import "../../styles/travel-club-design-system.css";
import "../globals.css";
import { createSiteVariables } from "@/components/public-site/site-tokens";

export const metadata: Metadata = {
  title: "Главная / Test 3 — Travel Club",
  robots: { index: false, follow: false },
};

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="ru"><body style={createSiteVariables()}>{children}</body></html>;
}
