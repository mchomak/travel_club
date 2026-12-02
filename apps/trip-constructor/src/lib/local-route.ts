import type { DayRoutePlan, RouteLeg } from "./day-route";
import type { MapLegMode, MapPlace } from "./contracts";

export function validRoutePlace(place: MapPlace | null): place is MapPlace {
  return !!place && Number.isFinite(place.latitude) && Math.abs(place.latitude) <= 90 && Number.isFinite(place.longitude) && Math.abs(place.longitude) <= 180;
}

/** A missing stop breaks the chain; a scheduled journey is never a local road. */
export function localRouteLegs(plan: DayRoutePlan, preferences: readonly MapLegMode[] = []): RouteLeg[] {
  const blocked = new Set<string>();
  for (const scheduled of plan.legs.filter(leg => leg.kind === "scheduled")) {
    const from = plan.nodes.findIndex(node => node.key === scheduled.from.key);
    const to = plan.nodes.findIndex(node => node.key === scheduled.to.key);
    if (from >= 0 && to > from) {
      for (let i = from; i < to; i++) blocked.add(`${plan.nodes[i].key}>${plan.nodes[i + 1].key}`);
    }
    if (from >= 0 && to < 0 && plan.nodes[from + 1]) blocked.add(`${scheduled.from.key}>${plan.nodes[from + 1].key}`);
    if (to >= 0 && from < 0 && plan.nodes[to - 1]) blocked.add(`${plan.nodes[to - 1].key}>${scheduled.to.key}`);
  }
  const insideJourney = (node: DayRoutePlan["nodes"][number]) => {
    if (!node.date || !node.time) return false;
    const at = `${node.date}T${node.time.slice(0, 5)}`;
    return plan.legs.some(leg => leg.kind === "scheduled" && node.itemId !== leg.itemId && leg.departureDate && leg.arrivalDate && leg.departureTime && leg.arrivalTime
      && at > `${leg.departureDate}T${leg.departureTime.slice(0, 5)}` && at < `${leg.arrivalDate}T${leg.arrivalTime.slice(0, 5)}`);
  };
  const nodes = plan.nodes.filter(node => !insideJourney(node));
  return nodes.slice(1).flatMap((to, index) => {
    const from = nodes[index], key = `${from.key}>${to.key}`;
    if (blocked.has(key) || plan.legs.some(leg => leg.kind === "scheduled" && (
      leg.from.key === from.key && (leg.to.key === to.key || !plan.nodes.some(node => node.key === leg.to.key))
      || leg.to.key === to.key && !plan.nodes.some(node => node.key === leg.from.key)))
      || !validRoutePlace(from.place) || !validRoutePlace(to.place) || from.itemId && from.itemId === to.itemId
      || from.place.latitude === to.place.latitude && from.place.longitude === to.place.longitude) return [];
    const existing = plan.legs.find(leg => leg.kind === "connection" && leg.key === key);
    const preference = preferences.find(value => value.from_key === from.key && value.to_key === to.key)?.mode;
    return [existing ?? { key, from, to, kind: "connection" as const, mode: preference === "walk" ? "walk" as const : "drive" as const }];
  });
}
