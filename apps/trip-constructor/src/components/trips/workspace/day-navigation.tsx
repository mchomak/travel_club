import { useLayoutEffect, useRef } from "react";
import type { TripInput } from "@/lib/contracts";
import { formatDate } from "@/lib/trip-ui";
import { SelectionIndicator } from "./selection-indicator";
import styles from "./workspace.module.css";

export function DayNavigation({ days, dayId, onDayChange }: { days: TripInput["days"]; dayId: string; onDayChange: (id: string) => void }) {
  const nav = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const container = nav.current, active = container?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!container || !active) return;
    const bounds = container.getBoundingClientRect(), selected = active.getBoundingClientRect();
    if (selected.left < bounds.left) container.scrollLeft += selected.left - bounds.left;
    else if (selected.right > bounds.right) container.scrollLeft += selected.right - bounds.right;
  }, [dayId, days]);
  return <nav ref={nav} className={styles.days} aria-label="Дни поездки">
    <SelectionIndicator selected={dayId} items={days} />
    {days.map(day => <button key={day.id} type="button" aria-pressed={dayId === day.id} onClick={() => onDayChange(day.id)}>{formatDate(day.date, true)}</button>)}
  </nav>;
}
