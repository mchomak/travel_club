import { z } from "zod";

export const categories = {
  stay: "Проживание", transfer: "Трансфер", food: "Еда", culture: "Культура",
  walk: "Прогулка", free: "Свободное время",
} as const;
export const clientColors = {
  navy: { label: "Синий TC", ink: "#172f50", paper: "#eaf0f8" },
  forest: { label: "Хвойный", ink: "#244e41", paper: "#e8f1eb" },
  clay: { label: "Терракота", ink: "#873f32", paper: "#f6e8df" },
  plum: { label: "Сливовый", ink: "#673c69", paper: "#f3eaf3" },
  sand: { label: "Песочный", ink: "#6f5227", paper: "#f6eedc" },
  cream: { label: "Кремовый", ink: "#47382d", paper: "#faf6ed" },
} as const;
const clientColor = z.enum(["navy", "forest", "clay", "plum", "sand", "cream"]);
const clientIcon = z.enum(["pin", "bed", "train", "meal", "museum", "walk", "sun", "camera"]);
export type ClientColor = z.infer<typeof clientColor>;
export type ClientIcon = z.infer<typeof clientIcon>;

const time = z.string().regex(/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/, "Укажите время в формате ЧЧ:ММ");
const date = z.iso.date();
const coordinates = z.tuple([z.number().gte(-90).lte(90), z.number().gte(-180).lte(180)]);
export const eventSchema = z.object({
  id: z.string().min(1), title: z.string().trim().min(1, "Введите название"), category: z.enum(["stay", "transfer", "food", "culture", "walk", "free"]),
  date, lastDate: date.nullable(), start: time, end: time,
  place: z.string(), address: z.string(), coordinates: coordinates.nullable(), meeting: z.string(),
  amount: z.number().int().nonnegative().max(100_000_000).nullable(), pricing: z.enum(["group", "person"]),
  pending: z.boolean(), description: z.string(), notes: z.string(),
  clientStyle: z.object({ icon: clientIcon.optional(), iconColor: clientColor.optional(), textColor: clientColor.optional() }).optional(),
  url: z.string().refine(value => !value || URL.canParse(value) && ["http:", "https:"].includes(new URL(value).protocol), "Укажите ссылку http или https"),
}).refine(event => event.start < event.end || Boolean(event.lastDate && event.date < event.lastDate), {
  path: ["end"], message: "Окончание должно быть позже начала",
});
export type TripEvent = z.infer<typeof eventSchema>;
const tripSchema = z.object({
  title: z.string().trim().min(1), destination: z.string().trim().min(1),
  participants: z.number().int().positive().max(1000),
  days: z.array(z.object({ date, title: z.string().trim().min(1) })).min(1).max(90),
  events: z.array(eventSchema).max(1500),
  work: z.object({
    note: z.string().max(8000).optional(),
    notes: z.array(z.object({ id: z.string(), text: z.string().max(8000) })).max(60).optional(),
    tasks: z.array(z.object({ id: z.string(), text: z.string().max(300), done: z.boolean() })).max(60),
    contacts: z.array(z.object({ id: z.string(), name: z.string().max(120), role: z.string().max(120), details: z.string().max(300) })).max(40),
  }).optional(),
  client: z.object({
    intro: z.string().max(4000),
    cover: z.string().max(700000).regex(/^(?:|data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+)$/),
    introColor: clientColor.optional(),
    background: clientColor.optional(),
  }).optional(),
}).superRefine((trip, context) => {
  const dates = new Set(trip.days.map(day => day.date));
  if (dates.size !== trip.days.length || trip.days.some((day, i) => i > 0 && day.date <= trip.days[i - 1].date)) {
    context.addIssue({ code: "custom", path: ["days"], message: "Даты должны идти по возрастанию без повторов" });
  }
  const ids = new Set<string>();
  trip.events.forEach((event, i) => {
    if (ids.has(event.id) || !dates.has(event.date) || event.lastDate &&
      (!dates.has(event.lastDate) || event.category !== "stay" || event.lastDate <= event.date)) {
      context.addIssue({ code: "custom", path: ["events", i], message: "Проверьте уникальность ID и даты события" });
    }
    ids.add(event.id);
  });
});
export type Trip = z.infer<typeof tripSchema>;
export const emptyWork: NonNullable<Trip["work"]> = { notes: [], tasks: [], contacts: [] };
export const emptyClient: NonNullable<Trip["client"]> = { intro: "", cover: "" };
const documentSchema = z.object({
  format: z.literal("travel-club-trip-prototype"), version: z.literal(1), trip: tripSchema,
});
export function parseImport(source: string): Trip {
  if (source.length > 2_000_000) throw new Error("Файл слишком большой. Лимит прототипа — 2 МБ.");
  let value: unknown;
  try { value = JSON.parse(source.replace(/^\uFEFF/, "")); }
  catch { throw new Error("Не удалось прочитать JSON. Проверьте кавычки, запятые и скобки."); }
  const result = documentSchema.safeParse(value);
  if (!result.success) {
    const issue = result.error.issues[0];
    if (issue.path[0] !== "trip") throw new Error("Нужен JSON прототипа формата travel-club-trip-prototype, версия 1. Рабочий экспорт Travel Club имеет другой формат.");
    throw new Error("Проверьте " + issue.path.join(".") + ". " + issue.message);
  }
  return result.data.trip;
}
export const serialize = (trip: Trip) => JSON.stringify({ format: "travel-club-trip-prototype", version: 1, trip }, null, 2);

export const money = (value: number) => new Intl.NumberFormat("ru-RU", {
  style: "currency", currency: "RUB", maximumFractionDigits: 0,
}).format(value);
const displayDate = (value: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("ru-RU", { ...options, timeZone: "UTC" }).format(new Date(value + "T12:00:00Z"));
export const shortDate = (value: string) => displayDate(value, { day: "numeric", month: "short" }).replace(".", "");
export const weekday = (value: string) => displayDate(value, { weekday: "short" });
export const tripDates = (trip: Trip) => shortDate(trip.days[0].date) + " — " + displayDate(trip.days.at(-1)!.date, { day: "numeric", month: "long", year: "numeric" });
export const timeRange = (event: TripEvent) => event.start + "–" + event.end;
export const cost = (event: TripEvent, participants: number) =>
  event.pending ? 0 : (event.amount ?? 0) * (event.pricing === "person" ? participants : 1);
export const total = (trip: Trip) => trip.events.reduce((sum, event) => sum + cost(event, trip.participants), 0);
export const schedule = (trip: Trip, date: string) => trip.events.filter(event => event.date === date && !event.lastDate);
export const stays = (trip: Trip, date: string) =>
  trip.events.filter(event => event.lastDate && event.date <= date && event.lastDate >= date);
const minutes = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3));
export function gapAfter(event: TripEvent, next?: TripEvent) {
  if (!next || next.start <= event.start) return null;
  const gap = minutes(next.start) - minutes(event.end);
  return gap >= 30 ? { label: event.end + "–" + next.start, minutes: gap } : null;
}
export function blankEvent(date: string): TripEvent {
  return {
    id: crypto.randomUUID(), title: "", category: "culture", date, lastDate: null, start: "09:00", end: "10:00",
    place: "", address: "", coordinates: null, meeting: "", amount: null, pricing: "group", pending: false,
    description: "", notes: "", url: "",
  };
}

export const levels = { blocker: "Блокирующие", warning: "Предупреждения", tip: "Рекомендации" } as const;
export type Level = keyof typeof levels;
export type Rule = "meeting" | "pickup" | "price" | "coordinates" | "description" | "gap";
export type Issue = { id: string; eventId: string; level: Level; rule: Rule; title: string; why: string; source: string };
export function findIssues(trip: Trip): Issue[] {
  const issues: Issue[] = [];
  for (const event of trip.events) {
    const add = (level: Level, rule: Rule, title: string, why: string, source = "Не заполнено") =>
      issues.push({ id: event.id + ":" + rule, eventId: event.id, level, rule, title, why, source });
    if (event.category === "culture" && !event.meeting.trim()) {
      add("blocker", "meeting", "Укажите вход или место встречи", "Клиенту нужно понимать, где начинается посещение.");
    }
    if (event.category === "transfer" && !event.meeting.trim()) {
      add("blocker", "pickup", "Укажите точку посадки", "Водителю и клиенту нужна одна и та же точка встречи.");
    }
    if (event.pending) {
      add("warning", "price", "Подтвердите стоимость", "Пока цена не подтверждена, она не входит в итог.", event.amount === null ? "Цена не указана" : money(event.amount) + " · ожидает подтверждения");
    }
    if (!event.coordinates && event.category !== "free") {
      add("tip", "coordinates", "Добавьте координаты", "Координаты позволяют сопоставить событие с точкой на схеме.");
    }
    if (!event.description.trim()) {
      add("tip", "description", "Добавьте описание для клиента", "Короткое описание помогает понять, что входит в программу.");
    }
  }
  for (const day of trip.days) {
    const events = schedule(trip, day.date).filter(event => event.category !== "free").sort((a, b) => a.start.localeCompare(b.start));
    events.slice(1).forEach((current, i) => {
      const previous = events[i];
      const gap = minutes(current.start) - minutes(previous.end);
      if (gap >= 15) return;
      issues.push({
        id: current.id + ":gap:" + previous.id, eventId: current.id, level: "warning", rule: "gap",
        title: gap < 0 ? "События пересекаются" : "Проверьте время между событиями",
        why: "После события «" + previous.title + "» нужно учесть дорогу или пересмотреть расписание. Ориентир проверки — 15 минут.",
        source: gap < 0 ? "Пересечение · " + Math.abs(gap) + " мин" : "Промежуток · " + gap + " мин",
      });
    });
  }
  return issues;
}
