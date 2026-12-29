"use client";
import { BrandSelect } from "../brand-fields";

import { useMemo } from "react";
import { Map as MapIcon, MapPin } from "lucide-react";
import { buildDayRoute } from "@/lib/day-route";
import { validRoutePlace } from "@/lib/local-route";
import { formatDate } from "@/lib/trip-ui";
import { DayRouteMap, type DayRouteMapProps } from "../day-route-map";
import styles from "./map-view.module.css";

export type MapViewProps = DayRouteMapProps & { onDayChange: (dayId: string) => void };

function focusBoundary(dayId: string, side: "start" | "end") {
  document.getElementById(`day-route-boundary-${dayId}-${side}`)?.querySelector("input")?.focus();
}

/** Uses the editor's selected day, selection and trip rather than maintaining a second draft. */
export function MapView({ onDayChange, trip, dayId, selectedItemId, onSelectItem, onOpenItem, onChange, onAddTransfer, hideBoundaries }: MapViewProps) {
  const plan = useMemo(() => buildDayRoute(trip, dayId), [trip, dayId]);
  const numbered = plan.nodes.filter(node => validRoutePlace(node.place));
  const selected = plan.nodes.find(node => node.itemId && node.itemId === selectedItemId);
  return <section className={styles.view} aria-label="Карта дня">
    <header className={styles.header}>
      <h2><MapIcon size={21} aria-hidden />Карта дня</h2>
      <label>День <BrandSelect value={dayId} onChange={event => onDayChange(event.target.value)}>
        {trip.days.filter(day => day.date >= trip.start_date && day.date <= trip.end_date).slice().sort((a, b) => a.date.localeCompare(b.date)).map((day, index) => <option key={day.id} value={day.id}>День {index + 1} · {formatDate(day.date)}</option>)}
      </BrandSelect></label>
    </header>
    <div className={styles.layout}>
      <DayRouteMap trip={trip} dayId={dayId} onChange={onChange} onAddTransfer={onAddTransfer} onOpenItem={onOpenItem} selectedItemId={selectedItemId} onSelectItem={onSelectItem} hideBoundaries={hideBoundaries} mapFirst />
      <div className={styles.places}>
      {selected && <div className={styles.selection}><strong><MapPin size={16} aria-hidden />{selected.label}</strong><p>{selected.place?.name || "Место не указано"}</p>
        {onOpenItem && <button type="button" className="secondary-button" onClick={() => onOpenItem(selected.itemId!)}>Открыть событие</button>}
      </div>}
      <ol className={styles.list} aria-label="Места дня">
        {plan.nodes.map(node => {
          const number = numbered.findIndex(value => value.key === node.key) + 1;
          return <li key={node.key} className={styles.item} data-selected={!!node.itemId && selectedItemId === node.itemId}>
            <span className={styles.number}>{number || "—"}</span>
            <div><strong>{node.label}</strong><p>{node.place && validRoutePlace(node.place) ? node.place.name : "Нет координат"}</p>
              {node.itemId && onSelectItem && <button type="button" className="text-link" aria-pressed={selectedItemId === node.itemId} onClick={() => onSelectItem(node.itemId!)}>Выбрать</button>}
              {node.itemId && !validRoutePlace(node.place) && onOpenItem && <button type="button" className="text-link" onClick={() => onOpenItem(node.itemId!)}>Указать место</button>}
              {!node.itemId && !hideBoundaries && !validRoutePlace(node.place) && (node.key === "day:start" || node.key === "day:end") && <button type="button" className="text-link" onClick={() => focusBoundary(dayId, node.key === "day:start" ? "start" : "end")}>Указать место</button>}
            </div>
          </li>;
        })}
      </ol>
      </div>
    </div>
  </section>;
}
