# Границы

MapView owns days, listed points, active route leg, selected event and sole MapCanvas. It imports MapTransferPanel from workspace/map-transfer-panel. Public props of the panel are trip: TripInput, leg: RouteLeg, routingEnabled: boolean, onApply: (item: ItemInput) => void, onGeometryChange: (geometry: MapRouteResult['geometry']) => void, optional onOpenItem: (id: string) => void. Parent mounts it keyed on leg/day. Panel may also render maintenance for an existing auto transfer supplied as leg.itemId. Parent owns presenting and dismissing it. Panel reuses the current planner/apply semantics. Existing DayRouteMap tests remain supported. Changes in editor use session mutations, no direct persistence.

API contract stays POST /api/maps/route with from/to/mode and authenticated runtime config. Production key handling stays out of source and task logs.
