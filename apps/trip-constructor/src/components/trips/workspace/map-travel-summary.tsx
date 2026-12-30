"use client";

import { useEffect, useRef, useState } from "react";
import { Car, Footprints } from "lucide-react";
import type { MapPlace } from "@/lib/contracts";
import { formatRouteDistance, formatRouteDuration } from "@/lib/day-route";
import { mapsClient, type MapRouteResult } from "@/lib/maps-client";
import styles from "./map-view.module.css";

export function MapTravelSummary({ from, to, enabled }: { from: MapPlace; to: MapPlace; enabled: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [results, setResults] = useState<{ walk: MapRouteResult | null; drive: MapRouteResult | null } | null>(null);
  useEffect(() => {
    if (!enabled || !ref.current) return;
    let active = true;
    const load = async () => {
      const request = (mode: "walk" | "drive") => mapsClient.route(from, to, mode).catch(() => null);
      const [walk, drive] = await Promise.all([request("walk"), request("drive")]);
      if (active) setResults({ walk, drive });
    };
    const observer = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer?.disconnect();
      void load();
    });
    if (observer) observer.observe(ref.current);
    else void load();
    return () => { active = false; observer?.disconnect(); };
  }, [enabled, from, to]);

  return <div ref={ref} className={styles.travelSummary} aria-label="Расстояние и время в пути">
    {(["walk", "drive"] as const).map(mode => {
      const Icon = mode === "walk" ? Footprints : Car;
      const result = enabled ? results?.[mode] : null;
      const value = result?.status === "ok"
        ? [result.distance_m, result.duration_s].every(number => number === 0)
          ? "На месте"
          : [result.distance_m === null ? "" : formatRouteDistance(result.distance_m),
            result.duration_s === null ? "" : formatRouteDuration(result.duration_s)].filter(Boolean).join(" · ") || "Нет данных"
        : enabled && !results ? "Рассчитываем…" : "Нет данных";
      return <span key={mode}><Icon size={15} aria-hidden />{mode === "walk" ? "Пешком" : "На машине"} <strong>{value}</strong></span>;
    })}
  </div>;
}
