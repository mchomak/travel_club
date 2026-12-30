"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { ExternalLink, Map as MapIcon } from "lucide-react";
import { autoTransferStatus } from "@/lib/auto-transfers";
import { buildDayRoute, type RouteLeg } from "@/lib/day-route";
import { localRouteLegs, validRoutePlace } from "@/lib/local-route";
import { mapDayDisplay } from "@/lib/map-day-display";
import { mapsErrorMessage, type MapRouteResult } from "@/lib/maps-client";
import { useMapsConfig } from "@/lib/use-maps-config";
import { DayRouteBoundaries, type DayRouteMapProps } from "../day-route-map";
import { MapCanvas } from "../map-canvas";
import { MapTransferPanel } from "./map-transfer-panel";
import { MapTravelSummary } from "./map-travel-summary";
import { DayNavigation } from "./day-navigation";
import styles from "./map-view.module.css";

export type MapViewProps = DayRouteMapProps & { onDayChange: (dayId: string) => void };

type ActiveRoute = { dayId: string; legKey: string; geometry: MapRouteResult["geometry"]; coordinates: string };
const coordinatesOf = (leg: RouteLeg) => JSON.stringify([leg.from.place?.latitude, leg.from.place?.longitude, leg.to.place?.latitude, leg.to.place?.longitude]);

/** Uses the editor's selected day, selection and trip rather than maintaining a second draft. */
export function MapView(props: MapViewProps) { return <MapViewDay key={props.dayId} {...props} />; }

function MapViewDay({ onDayChange, trip, dayId, selectedItemId, onSelectItem, onOpenItem, onChange, onAddTransfer, hideBoundaries }: MapViewProps) {
  const plan = useMemo(() => buildDayRoute(trip, dayId), [trip, dayId]);
  const day = trip.days.find(value => value.id === dayId);
  const { route, transfers, mapNodes, places } = useMemo(() => mapDayDisplay(plan, trip.items, day?.date), [plan, trip.items, day?.date]);
  const days = trip.days.filter(value => value.date >= trip.start_date && value.date <= trip.end_date).slice().sort((a, b) => a.date.localeCompare(b.date));
  const legs = localRouteLegs(route, day?.map_leg_modes ?? []);
  const saved = trip.items.filter(item => item.day_id === dayId && item.auto_transfer);
  const [active, setActive] = useState<ActiveRoute | null>(null);
  const [online, setOnline] = useState(() => typeof navigator === "undefined" || navigator.onLine);
  const { config, error, retry } = useMapsConfig();
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener("online", update); window.addEventListener("offline", update);
    return () => { window.removeEventListener("online", update); window.removeEventListener("offline", update); };
  }, []);
  // The active key includes the day, so a previous line is never shown during a day switch.
  const activeLeg = active?.dayId === dayId ? legs.find(leg => leg.key === active.legKey) ?? saved.map(item => { const leg = autoTransferStatus(trip, item).leg; return leg ? { ...leg, itemId: item.id } : null; }).find(leg => leg?.key === active.legKey) : undefined;
  const applyTransfer = (item: typeof trip.items[number]) => onAddTransfer ? onAddTransfer(item) : onChange({ items: trip.items.some(value => value.id === item.id) ? trip.items.map(value => value.id === item.id ? item : value) : [...trip.items, item] });
  const openLeg = (leg: RouteLeg) => setActive(current => current?.dayId === dayId && current.legKey === leg.key ? null : { dayId, legKey: leg.key, geometry: null, coordinates: coordinatesOf(leg) });
  const updateGeometry = (leg: RouteLeg, geometry: MapRouteResult["geometry"]) => setActive(current => current?.dayId === dayId && current.legKey === leg.key ? { ...current, geometry, coordinates: coordinatesOf(leg) } : current);
  if (!day) return null;
  return <section className={styles.view} aria-label="Карта дня" onFocus={() => setOnline(navigator.onLine)}>
    <header className={styles.header}>
      <h2><MapIcon size={21} aria-hidden />Карта дня</h2>
    </header>
    <DayNavigation days={days} dayId={dayId} onDayChange={onDayChange} />
    {!hideBoundaries && <details className={styles.boundaries}><summary>Настроить границы дня</summary><DayRouteBoundaries trip={trip} dayId={dayId} onChange={onChange} /></details>}
    <div className={styles.layout}>
      <div className={styles.map}>
        {!config && !error && <p role="status">Загружаем карту…</p>}
        {!!error && <p role="status">{mapsErrorMessage(error)} <button type="button" className="text-link" onClick={retry}>Повторить</button></p>}
        {config && !config.maps_key && <p role="status">Карта ещё не настроена.</p>}
        {!online && <p role="status">Нет соединения с картой.</p>}
        {online && config?.maps_key && <MapCanvas label="Карта выбранного дня" mapsKey={config.maps_key} nodes={mapNodes} geometries={activeLeg && active?.geometry && active.coordinates === coordinatesOf(activeLeg) ? [active.geometry] : []} selectedItemId={selectedItemId} onSelectItem={onSelectItem} />}
        {!mapNodes.length && <p className={styles.hint}>Добавьте место к событию, чтобы увидеть точки на карте.</p>}
        {places.length > 0 && <ol className={styles.legend} aria-label="Основные события на карте" tabIndex={0}>
          {places.map(({ node, place, number }) => <li key={node.key}>
            <span className={styles.legendNumber}>{number}</span>
            <span><strong>{node.label}</strong>{place.name !== node.label && <small>{place.name}</small>}</span>
            <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${place.latitude},${place.longitude}`)}`}
              target="_blank" rel="noopener noreferrer" aria-label={`Открыть в Google Maps: ${place.name}`} title="Открыть в Google Maps"><ExternalLink size={17} aria-hidden /></a>
          </li>)}
        </ol>}
      </div>
      <div className={styles.places}>
        <h3>Маршрут дня</h3>
        <ol className={styles.list} aria-label="Места дня">
          {route.nodes.map((node, index) => {
            const number = mapNodes.findIndex(value => value.key === node.key) + 1;
            const leg = legs.find(value => value.from.key === node.key);
            const transfer = leg && saved.find(item => item.auto_transfer?.from_key === leg.from.key && item.auto_transfer?.to_key === leg.to.key);
            const effectiveLeg = transfer ? { ...leg!, itemId: transfer.id, mode: transfer.auto_transfer!.mode } : leg?.from.itemId && leg.to.itemId ? leg : undefined;
            const next = route.nodes[index + 1];
            const manualTransfer = next && transfers.get(`${node.key}>${next.key}`);
            const destination = manualTransfer ? next.place : transfer ? leg?.to.place : null;
            return <Fragment key={node.key}>
              <li className={styles.item} data-selected={!!node.itemId && selectedItemId === node.itemId}>
                {node.itemId && onSelectItem ? <button type="button" className={styles.point} aria-pressed={selectedItemId === node.itemId} onClick={() => onSelectItem(node.itemId!)}><span className={styles.number}>{number || "—"}</span><span className={styles.pointText}><strong>{node.label}</strong>{node.time && <time>{node.time.slice(0, 5)}</time>}{validRoutePlace(node.place) && node.place.name !== node.label && <small>{node.place.name}</small>}{!validRoutePlace(node.place) && <small>Нет координат</small>}</span></button> : <div className={styles.point}><span className={styles.number}>{number || "—"}</span><span className={styles.pointText}><strong>{node.label}</strong>{!validRoutePlace(node.place) && <small>Нет координат</small>}</span></div>}
                {node.itemId && !validRoutePlace(node.place) && onOpenItem && <button type="button" className={styles.edit} onClick={() => onOpenItem(node.itemId!)}>Указать место</button>}
              </li>
              {(effectiveLeg || manualTransfer) && <li className={styles.connection}>
                {validRoutePlace(node.place) && validRoutePlace(destination ?? null) && destination && <MapTravelSummary
                  key={`${node.place.latitude},${node.place.longitude}:${destination.latitude},${destination.longitude}`}
                  from={node.place} to={destination} enabled={!!config?.routing_enabled && online} />}
                {manualTransfer && onOpenItem && <button type="button" className={styles.editTransfer} onClick={() => onOpenItem(manualTransfer)}>Открыть трансфер</button>}
                {!manualTransfer && effectiveLeg && <><button type="button" className={styles.transfer} aria-expanded={activeLeg?.key === effectiveLeg.key} aria-label={`Переезд: ${effectiveLeg.from.label} — ${effectiveLeg.to.label}`} onClick={() => openLeg(effectiveLeg)}>{transfer ? "Открыть расчёт" : activeLeg?.key === effectiveLeg.key ? "Скрыть расчёт" : "Оценить переезд"}</button>
                {activeLeg?.key === effectiveLeg.key && <MapTransferPanel key={`${dayId}:${effectiveLeg.key}:${transfer?.id ?? "new"}`} trip={trip} leg={effectiveLeg} routingEnabled={!!config?.routing_enabled && online} onApply={applyTransfer} onOpenItem={onOpenItem} onGeometryChange={geometry => updateGeometry(effectiveLeg, geometry)} />}</>}
              </li>}
            </Fragment>;
          })}
        </ol>
        {saved.filter(item => !legs.some(leg => item.auto_transfer?.from_key === leg.from.key && item.auto_transfer?.to_key === leg.to.key)).map(item => {
          const status = autoTransferStatus(trip, item);
          return <div className={styles.orphan} key={item.id}><strong>{item.title}</strong><small>{status.stale ? "Исходные места или расписание изменились." : "Сохранённый переезд"}</small>{status.leg && <><button type="button" className={styles.transfer} aria-expanded={activeLeg?.key === status.leg.key} onClick={() => openLeg(status.leg!)}>Обновить переезд</button>{activeLeg?.key === status.leg.key && <MapTransferPanel key={`${dayId}:${status.leg.key}:${item.id}`} trip={trip} leg={{ ...status.leg, itemId: item.id }} routingEnabled={!!config?.routing_enabled && online} onApply={applyTransfer} onOpenItem={onOpenItem} onGeometryChange={geometry => updateGeometry(status.leg!, geometry)} />}</>}{!status.leg && onOpenItem && <button type="button" className="text-link" onClick={() => onOpenItem(item.id)}>Уточнить переезд</button>}</div>;
        })}
        {plan.warnings.map(warning => <p className={styles.hint} role="status" key={warning}>{warning}</p>)}
      </div>
    </div>
  </section>;
}
