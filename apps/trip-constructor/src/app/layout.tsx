import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Travel Club",
  description: "Путешествия, продуманные в деталях",
  manifest: "/admin/constructor-pwa/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Travel Club", statusBarStyle: "default" },
  icons: { apple: "/admin/constructor-pwa/apple-touch-icon.png" },
};
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="ru"><body>{children}</body></html>;
}
