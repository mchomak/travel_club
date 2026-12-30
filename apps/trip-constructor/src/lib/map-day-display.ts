import type { MapPlace, TripInput } from "./contracts";
import type { DayRoutePlan, RouteNode } from "./day-route";
import { validRoutePlace } from "./local-route";

const nearbyMeters = 150;

function nearby(first: MapPlace | null, second: MapPlace | null): boolean {
  if (!validRoutePlace(first) || !validRoutePlace(second)) return false;
  const radians = Math.PI / 180;
  const latitude = Math.sin((first.latitude - second.latitude) * radians / 2);
  const longitude = Math.sin((first.longitude - second.longitude) * radians / 2);
  const chord = latitude ** 2 + Math.cos(first.latitude * radians) * Math.cos(second.latitude * radians) * longitude ** 2;
  return 12_742_000 * Math.asin(Math.sqrt(Math.min(1, chord))) <= nearbyMeters;
}

/** Project route rows for display while preserving the original schedule and saved items. */
export function mapDayDisplay(plan: DayRoutePlan, items: TripInput["items"], date: string | undefined) {
  const types = new Map(items.map(item => [item.id, item.type]));
  const isTransfer = (node: RouteNode) => !!node.itemId && types.get(node.itemId) === "transfer";
  const isEvent = (node: RouteNode | undefined): node is RouteNode & { itemId: string } => !!node?.itemId && !isTransfer(node);
  const hidden = new Set<string>();
  const transfers = new Map<string, string>();

  for (const [index, pickup] of plan.nodes.entries()) {
    if (pickup.kind !== "departure" || !pickup.itemId || !isTransfer(pickup)) continue;
    const [before, dropoff, after] = [plan.nodes[index - 1], plan.nodes[index + 1], plan.nodes[index + 2]];
    if (dropoff?.kind !== "arrival" || dropoff.itemId !== pickup.itemId || !isEvent(before) || !isEvent(after) || before.itemId === after.itemId) continue;
    if (!nearby(before.place, pickup.place) || !nearby(after.place, dropoff.place)) continue;
    hidden.add(pickup.itemId);
    transfers.set(`${before.key}>${after.key}`, pickup.itemId);
  }

  const route = {
    ...plan,
    nodes: plan.nodes.filter(node => !node.itemId || !hidden.has(node.itemId)),
    legs: plan.legs.filter(leg => !leg.itemId || !hidden.has(leg.itemId)),
  };
  // Hotels with a check-in/out today also belong to the overview, including alternatives.
  const knownItems = new Set(route.nodes.map(node => node.itemId));
  const hotels: RouteNode[] = items.filter(item => date && item.type === "hotel" && !knownItems.has(item.id)
    && (item.check_in === date || item.check_out === date) && validRoutePlace(item.map_place ?? null))
    .map(item => ({ key: `item:${item.id}:start`, itemId: item.id, label: item.title, kind: "event", place: item.map_place ?? null }));
  const mapNodes = [...route.nodes, ...hotels].filter(node => validRoutePlace(node.place));
  const places = mapNodes.flatMap((node, index) => isEvent(node) && validRoutePlace(node.place)
    ? [{ node, place: node.place, number: index + 1 }] : []);

  return { route, transfers, mapNodes, places };
}
