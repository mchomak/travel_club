import type { ItemInput, TripInput, TripUpdate } from "./contracts";

export type Choice = "local" | "server";
export interface DraftConflict { path: string; reason: string; local: unknown; server: unknown }
type Row = Record<string, unknown>;
const record = (value: unknown): value is Row => typeof value === "object" && !!value && !Array.isArray(value);
const decimals = new Set(["unit_price", "quantity", "rate", "pricing_percent"]);

function equal(a: unknown, b: unknown, key = ""): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => equal(v, b[i]));
  if (record(a) && record(b)) {
    return [...new Set([...Object.keys(a), ...Object.keys(b)])].every(k => equal(a[k], b[k], k));
  }
  if (decimals.has(key) && typeof a === "string" && typeof b === "string") {
    const normalize = (s: string) => s.includes(".") ? s.replace(/0+$/, "").replace(/\.$/, "") : s;
    return normalize(a) === normalize(b);
  }
  return false;
}

function combine(base: unknown, local: unknown, server: unknown, choice: Choice, conflicts: DraftConflict[], path = "", key = ""): unknown {
  if (equal(base, local, key) || equal(local, server, key)) return server;
  // Even an equivalent server subtree can contain newly normalized decimals.
  // Descend into containers to retain those alongside edits to sibling fields.
  if (base === server || !record(base) && !Array.isArray(base) && equal(base, server, key)) return local;
  if (record(base) && record(local) && record(server)) {
    const fields = new Set([...Object.keys(local), ...Object.keys(server)]);
    return Object.fromEntries([...fields].map(field => [
      field, combine(base[field], local[field], server[field], choice, conflicts, path ? path + "." + field : field, field),
    ]));
  }
  if (Array.isArray(local) && Array.isArray(server) && (base === undefined || Array.isArray(base))) {
    const by = key === "rates" ? "currency" : "id";
    const original: Row[] = base ?? [];
    if ([...original, ...local, ...server].every(v => record(v) && typeof v[by] === "string")) {
      const index = (list: Row[]) => new Map(list.map(row => [String(row[by]), row]));
      const b = index(original), l = index(local), s = index(server);
      const common = (id: string) => b.has(id) && l.has(id) && s.has(id);
      const order = [...b.keys()].filter(common);
      const ours = [...l.keys()].filter(common), theirs = [...s.keys()].filter(common);
      // Item order is persisted in position per day. Server array order is incidental.
      const moved = key !== "items" && key !== "days" && key !== "rates" && !equal(order, ours);
      const collision = moved && !equal(order, theirs) && !equal(ours, theirs);
      if (collision) conflicts.push({ path, reason: "Порядок одного списка изменён с двух сторон", local, server });
      const ids = moved && (!collision || choice === "local")
        ? new Set([...l.keys(), ...s.keys()]) : new Set([...s.keys(), ...l.keys()]);
      return [...ids].map(id => combine(b.get(id), l.get(id), s.get(id), choice, conflicts, path + "." + id))
        .filter(row => row !== undefined);
    }
  }
  if (equal(base, server, key)) return local;
  const removed = base !== undefined && (local === undefined || server === undefined);
  // Ordinary text edits follow the latest local intent; destructive and financial
  // conflicts remain explicit and are handled below.
  const structural = /(^id$|_id$|_ids$|url|link|currency|mode|status|date|time|price|rate|percent|quantity|capacity|position|type|subtype|icon|color|background|provider|signature|code)/i;
  if (!removed && typeof local === "string" && typeof server === "string" && !structural.test(key)) return local;
  conflicts.push({ path, reason: removed ? "Удаление против изменения" : "Разные значения одного поля", local, server });
  return choice === "local" ? local : server;
}

// Two tabs can generate different UUIDs for the same newly added date. Keep
// the persisted UUID and move both ends of local events onto that day before
// comparing fields. The user's day content still participates in the merge.
function alignDays(local: TripInput, server: TripInput): TripInput {
  const persisted = new Map(server.days.map(day => [day.date, day.id]));
  const stableIds = new Set(persisted.values());
  const aliases = new Map<string, string>();
  for (const day of local.days) {
    const id = persisted.get(day.date);
    if (id && !stableIds.has(day.id)) aliases.set(day.id, id);
  }
  if (!aliases.size) return local;
  const remap = (id: string | null) => id && (aliases.get(id) ?? id);
  return {
    ...local,
    days: local.days.map(day => ({ ...day, id: aliases.get(day.id) ?? day.id })),
    items: local.items.map(item => ({ ...item, day_id: remap(item.day_id), end_day_id: remap(item.end_day_id) })),
  };
}

// The acknowledgement may normalize unchanged fields or generate whole days.
// Only edits *after* the outgoing snapshot take precedence over that response.
export function rebaseDraft(sent: TripInput, latest: TripInput, saved: TripInput): TripInput {
  const input: TripInput & Partial<Pick<TripUpdate, "version" | "shift_program_days" | "validate_event_schedule">> = { ...sent };
  delete input.version;
  delete input.shift_program_days;
  delete input.validate_event_schedule;
  const edited = alignDays(latest, saved);
  const result = combine(alignDays(input, saved), edited, saved, "local", []) as TripInput;
  if (latest.start_date < saved.start_date || latest.end_date > saved.end_date) {
    // Undo can expand a just-confirmed range before its reply arrives. The
    // outgoing request still had the removed rows, so a plain diff loses them.
    const days = byId(result.days), items = byId(result.items);
    for (const day of edited.days) {
      if (day.date >= latest.start_date && day.date <= latest.end_date && !days.has(day.id)) days.set(day.id, day);
    }
    for (const row of edited.items) {
      if (!items.has(row.id)) items.set(row.id, row);
    }
    return { ...result, days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)), items: [...items.values()] };
  }
  return equal(result, saved) ? saved : result;
}

const costs = [
  "currency", "unit_price", "price_pending", "calculation_mode", "participants_override",
  "capacity", "rooms_override", "quantity", "duration_days", "included", "check_in", "check_out",
] as const;
const schedule = ["day_id", "end_day_id", "check_in", "check_out", "start_time", "end_time", "duration_days"] as const;
const dates = (t: TripInput) => [t.start_date, t.end_date];
const byId = <T extends { id: string }>(list: T[]) => new Map(list.map(row => [row.id, row]));
function fields<T extends object>(row: T | undefined, names: readonly (keyof T)[]) {
  return row && Object.fromEntries(names.map(name => [name, row[name]]));
}

export function mergeDraft(base: TripInput, local: TripInput, server: TripInput, choice: Choice = "local") {
  local = alignDays(local, server);
  base = alignDays(base, server);
  const conflicts: DraftConflict[] = [];
  const selected = choice === "local" ? local : server;
  const merged = combine(base, local, server, choice, conflicts) as TripInput;
  // Copy before applying coupled choices, since combine can reuse whole subtrees.
  const draft = { ...merged, rates: [...merged.rates] };
  const pricing = (trip: TripInput) => fields(trip, ["pricing_mode", "pricing_percent"]);
  if (!equal(pricing(base), pricing(local)) && !equal(pricing(base), pricing(server))
      && !equal(pricing(local), pricing(server))) {
    conflicts.push({ path: "pricing_mode", reason: "Процент зависит от способа расчёта цены",
      local: pricing(local), server: pricing(server) });
    draft.pricing_mode = selected.pricing_mode;
    draft.pricing_percent = selected.pricing_percent;
  }
  const b = byId(base.items), l = byId(local.items), s = byId(server.items);
  const items = byId(merged.items), days = byId(merged.days);
  const choose = <T extends { id: string }>(rows: Map<string, T>, id: string, value: T | undefined) => {
    if (value) rows.set(id, value);
    else rows.delete(id);
  };
  const dateChange = (t: TripInput) => !equal(dates(base), dates(t));
  const distinctDates = !equal(dates(local), dates(server));
  let dateConflict = distinctDates && dateChange(local) && dateChange(server);
  const rate = (t: TripInput, currency: string) => t.rates.find(r => r.currency === currency);
  const affected = new Set<string>();
  const changedPositions = (t: TripInput) => {
    const changes = new Map<string | null, Record<string, number>>();
    for (const item of t.items) {
      const old = b.get(item.id);
      if (old && old.position !== item.position) {
        const group = changes.get(item.day_id) ?? {};
        group[item.id] = item.position;
        changes.set(item.day_id, group);
      }
    }
    return changes;
  };
  const theirs = changedPositions(server);
  for (const [group, positions] of changedPositions(local)) {
    if (!theirs.has(group) || equal(positions, theirs.get(group))) continue;
    conflicts.push({ path: "items.position", reason: "Порядок событий одного дня изменён с двух сторон",
      local: positions, server: theirs.get(group) });
    for (const row of selected.items) {
      const target = items.get(row.id);
      if (target && row.day_id === group) items.set(row.id, { ...target, position: row.position });
    }
  }

  for (const id of new Set([...l.keys(), ...s.keys()])) {
    const old = b.get(id), left = l.get(id), right = s.get(id);
    const chosen = choice === "local" ? left : right;
    const path = "items." + id;
    // Moving a hotel changes the number and placement of billable nights.
    // Choosing a cost bundle must keep check-in aligned with its day UUID.
    const stay = old?.calculation_mode === "hotel" || left?.calculation_mode === "hotel" || right?.calculation_mode === "hotel";
    const price = (item?: ItemInput) => fields(item, stay ? [...costs, "day_id", "end_day_id"] : costs);
    const leftPrice = !equal(price(old), price(left)), rightPrice = !equal(price(old), price(right));
    const currencySet = new Set([old?.currency, left?.currency, right?.currency]);
    let fx = false;
    for (const currency of currencySet) {
      if (!currency) continue;
      const changed = (t: TripInput) => !equal(rate(base, currency), rate(t, currency));
      if ((changed(local) && rightPrice || changed(server) && leftPrice)
          && !equal(rate(local, currency), rate(server, currency))) {
        affected.add(currency);
        fx = true;
      }
    }
    const coupled = (key: "participants" | "base_currency") => local[key] !== server[key]
      && (local[key] !== base[key] && rightPrice || server[key] !== base[key] && leftPrice);
    const people = coupled("participants"), currency = coupled("base_currency");
    const priceConflict = left && right && leftPrice && rightPrice && !equal(price(left), price(right));
    if (people || currency || fx || priceConflict) {
      const details = (trip: TripInput, item?: ItemInput) => ({
        ...price(item), participants: trip.participants, base_currency: trip.base_currency,
        rates: trip.rates.filter(r => currencySet.has(r.currency)),
      });
      if (people || currency || fx || !conflicts.some(c => c.path.startsWith(path + "."))) {
        conflicts.push({ path, reason: "Участники, валюта и условия расчёта влияют на стоимость",
          local: details(local, left), server: details(server, right) });
      }
      if (people) draft.participants = selected.participants;
      if (currency) draft.base_currency = selected.base_currency;
      const target = items.get(id);
      // Positions are relative to the chosen day. Same-day reordering is independent of price.
      choose(items, id, !chosen || !target ? chosen : {
        ...target, ...price(chosen),
        position: stay && left?.day_id !== right?.day_id ? chosen.position : target.position,
      });
    }

    if (!distinctDates) continue;
    const related = (t: TripInput, row?: ItemInput) => {
      if (equal(old, row)) return false;
      if (!equal(fields(old, schedule), fields(row, schedule))) return true;
      const ids = [row?.day_id, row?.end_day_id];
      return base.days.some(day => ids.includes(day.id) && (day.date < t.start_date || day.date > t.end_date))
        || !!row?.check_in && (row.check_in < t.start_date || row.check_in > t.end_date);
    };
    if (dateChange(local) && related(local, right) || dateChange(server) && related(server, left)) {
      dateConflict = true;
      conflicts.push({ path, reason: "Событие зависит от изменённых дат", local: left, server: right });
      choose(items, id, chosen);
    }
  }
  if (distinctDates) {
    const baseDays = byId(base.days), localDays = byId(local.days), serverDays = byId(server.days);
    for (const id of new Set([...localDays.keys(), ...serverDays.keys()])) {
      const left = localDays.get(id), right = serverDays.get(id);
      const affectedDay = (t: TripInput, day: typeof left) => day && dateChange(t)
        && (day.date < t.start_date || day.date > t.end_date) && !equal(day, baseDays.get(id));
      if (affectedDay(local, right) || affectedDay(server, left)) {
        dateConflict = true;
        conflicts.push({ path: "days." + id, reason: "День вне нового диапазона", local: left, server: right });
        choose(days, id, choice === "local" ? left : right);
      }
    }
  }
  if (dateConflict) {
    conflicts.push({ path: "start_date", reason: "Диапазон дат влияет на программу", local: dates(local), server: dates(server) });
    draft.start_date = selected.start_date;
    draft.end_date = selected.end_date;
    // A confirmed reduction physically removes whole rows. Choosing the longer
    // range must restore even unchanged dependencies that combine saw as deletions.
    const affectedDays = new Set<string>();
    const selectedDays = byId(selected.days);
    const selectedItems = choice === "local" ? l : s;
    const outside = (date: string) => date < local.start_date || date > local.end_date
      || date < server.start_date || date > server.end_date;
    for (const day of [...base.days, ...local.days, ...server.days]) {
      if (!outside(day.date)) continue;
      affectedDays.add(day.id);
      choose(days, day.id, selectedDays.get(day.id));
    }
    for (const row of [...base.items, ...local.items, ...server.items]) {
      if (row.day_id && affectedDays.has(row.day_id) || row.end_day_id && affectedDays.has(row.end_day_id)
        || row.check_in && outside(row.check_in) || row.check_out && (row.check_out > local.end_date || row.check_out > server.end_date)) {
        choose(items, row.id, selectedItems.get(row.id));
      }
    }
  }
  if (local.base_currency !== server.base_currency &&
      (local.base_currency !== base.base_currency && !equal(base.rates, server.rates)
      || server.base_currency !== base.base_currency && !equal(base.rates, local.rates))) {
    conflicts.push({ path: "rates", reason: "Смена основной валюты меняет смысл курсов",
      local: [local.base_currency, local.rates], server: [server.base_currency, server.rates] });
    draft.base_currency = selected.base_currency;
    draft.rates = selected.rates;
  } else if (affected.size) {
    draft.rates = [...draft.rates.filter(r => !affected.has(r.currency)), ...selected.rates.filter(r => affected.has(r.currency))];
  }
  draft.items = [...items.values()];
  draft.days = [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
  // A single repeated numeric edit has an unambiguous local winner only when
  // the surrounding calculation context is unchanged on both sides.
  const safePercent = base.pricing_mode === local.pricing_mode && base.pricing_mode === server.pricing_mode;
  const remaining = conflicts.filter(conflict => {
    if (safePercent && (conflict.path === "pricing_percent" || conflict.path === "pricing_mode")) return false;
    const match = /^items\.([^.]+)\.(unit_price|quantity|start_time|end_time)$/.exec(conflict.path);
    if (!match) return true;
    const old = b.get(match[1]), left = l.get(match[1]), right = s.get(match[1]);
    if (!old || !left || !right || local.participants !== base.participants || server.participants !== base.participants
        || local.base_currency !== base.base_currency || server.base_currency !== base.base_currency
        || !equal(local.rates, base.rates) || !equal(server.rates, base.rates)) return true;
    const numeric = match[2] === "unit_price" || match[2] === "quantity";
    const context = (item: ItemInput) => fields(item, [
      ...costs.filter(key => numeric ? key !== match[2] : key !== "quantity" && key !== "unit_price"),
      ...schedule.filter(key => key !== "start_time" && key !== "end_time"),
    ]);
    return !equal(context(old), context(left)) || !equal(context(old), context(right));
  });
  return { draft, conflicts: remaining };
}
