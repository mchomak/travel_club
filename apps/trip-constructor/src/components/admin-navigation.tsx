"use client";

import Link from "next/link";
import { Compass, FlaskConical, Inbox, Map, PanelLeftClose, PanelLeftOpen, UserRound } from "lucide-react";
import { usePathname } from "next/navigation";
import { useState, useSyncExternalStore } from "react";

const links = [
  { href: "/admin/leads", label: "Заявки", Icon: Inbox },
  { href: "/admin/trips", label: "Поездки", Icon: Map },
  { href: "/admin/account", label: "Аккаунт", Icon: UserRound },
];

const wideScreen = "(min-width: 1280px)";
function subscribeToViewport(callback: () => void) {
  const query = window.matchMedia(wideScreen);
  query.addEventListener("change", callback);
  return () => query.removeEventListener("change", callback);
}
function isWideScreen() { return window.matchMedia(wideScreen).matches; }
function serverViewport() { return false; }

export function AdminNavigation() {
  const pathname = usePathname() ?? "";
  const wide = useSyncExternalStore(subscribeToViewport, isWideScreen, serverViewport);
  const [preference, setPreference] = useState<{ inTrip: boolean; expanded: boolean } | null>(null);
  const inTrip = /^\/admin\/trips\/[^/]+/.test(pathname);
  const expanded = preference?.inTrip === inTrip ? preference.expanded : wide && !inTrip;
  const toggleLabel = expanded ? "Свернуть меню" : "Развернуть меню";

  return <aside className={`shrink-0 border-r border-line bg-paper py-5 ${expanded ? "w-[190px] px-4" : "w-16 px-2"}`}>
    <div className={`flex flex-col gap-2 ${expanded ? "items-start" : "items-center"}`}>
      <Link href="/admin/trips" aria-label="Travel Club" title={expanded ? undefined : "Travel Club"} className="flex min-h-11 min-w-0 items-center gap-1 text-base font-semibold">
        <Compass size={20} className="shrink-0 text-accent" aria-hidden />{expanded && <span>Travel Club</span>}
      </Link>
      <button type="button" aria-label={toggleLabel} title={toggleLabel} aria-expanded={expanded} aria-controls="admin-navigation" onClick={() => setPreference({ inTrip, expanded: !expanded })} className="flex size-11 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-green-50 hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
        {expanded ? <PanelLeftClose size={18} aria-hidden /> : <PanelLeftOpen size={18} aria-hidden />}
      </button>
    </div>
    <nav id="admin-navigation" aria-label="Основная навигация" className="mt-6 flex flex-col gap-2">
      {[...links, ...(process.env.NODE_ENV === "development" ? [{ href: "/admin/event-playground", label: "Event Editor Playground", Icon: FlaskConical }] : [])].map(({ href, label, Icon }) => {
        const active = pathname === href || pathname.startsWith(`${href}/`);
        return <Link key={href} href={href} aria-label={label} aria-current={active ? "page" : undefined} title={expanded ? undefined : label}
          className={`flex min-h-11 items-center gap-3 rounded-lg px-3 font-medium transition-colors ${active ? "bg-green-50 text-accent" : "text-muted hover:bg-green-50 hover:text-accent"}`}>
          <Icon size={18} className="shrink-0" aria-hidden />{expanded && <span className="min-w-0 break-words">{label}</span>}
        </Link>;
      })}
    </nav>
  </aside>;
}
