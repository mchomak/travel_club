import type { Trip as PrototypeTrip } from "../src/app/dev/trip-builder-prototype/model";
import type { TripDocument, TripInput } from "../src/lib/contracts";
import { newItem } from "../src/lib/trip-ui";
import { tripInput } from "../src/lib/trips";

// The prototype has no flight/stages: it displays the same stage strings in a transfer description.
export const scenario = {
  title: "Киото — длинное синтетическое название путешествия для проверки переноса и границ интерфейса",
  destination: "Киото, Япония", participants: 2,
  dates: Array.from({ length: 7 }, (_, i) => `2028-05-0${i + 1}`),
  flight: "Перелёт в Киото", hotel: "Отель у реки", activity: "Прогулка по историческим кварталам с очень длинным названием для проверки переноса",
  stages: ["Регистрация в аэропорту", "Пересадка в Токио"], note: "Уточнить время заселения", task: "Написать гиду", contact: "Стойка отеля", intro: "Синтетическая программа для визуального сравнения.",
};

export function prototypeFixture(): PrototypeTrip {
  const event = (id: string, date: string, category: PrototypeTrip["events"][number]["category"], title: string) => ({
    id, date, lastDate: null, start: "10:00", end: "11:00", category, title, place: "Киото", address: "Киото", coordinates: [35, 135.76] as [number, number], meeting: "", amount: 1000, pricing: "group" as const, pending: false, description: "Описание события", notes: scenario.note, url: "",
  });
  return { title: scenario.title, destination: scenario.destination, participants: scenario.participants,
    days: scenario.dates.map((date, i) => ({ date, title: `День ${i + 1}` })),
    events: [
      { ...event("flight", scenario.dates[0], "transfer", scenario.flight), description: scenario.stages.join("; "), pending: true, amount: null },
      { ...event("hotel", scenario.dates[0], "stay", scenario.hotel), lastDate: scenario.dates[2], start: "15:00", end: "11:00", amount: 27000 },
      { ...event("activity", scenario.dates[1], "culture", scenario.activity), amount: 1000 },
    ],
    work: { notes: [{ id: "note", text: scenario.note }], tasks: [{ id: "task", text: scenario.task, done: false }], contacts: [{ id: "contact", name: scenario.contact, role: "Отель", details: "Связаться с отелем" }] },
    client: { intro: scenario.intro, cover: "" },
  };
}

export function productFixture(document: TripDocument): TripInput {
  const trip = tripInput(document);
  if (trip.days.length !== 7) throw new Error("Expected seven synthetic days");
  const [first, second] = trip.days;
  trip.days = trip.days.map((day, i) => ({ ...day, title: `День ${i + 1}`, country: "Япония", city: "Киото" }));
  const item = (type: "flight" | "hotel" | "excursion", day = first) => ({ ...newItem(type, day, "RUB", trip.start_date), location: "Киото", internal_note: scenario.note, map_place: { name: "Киото", address: "Киото", latitude: 35, longitude: 135.76, provider: "manual" as const }, description: "Описание события" });
  trip.items = [
    { ...item("flight"), title: scenario.flight, start_time: "10:00", end_time: "11:00", price_pending: true, included: false, description: scenario.stages.join("; "), stages: scenario.stages.map(title => ({ id: crypto.randomUUID(), title, start_time: null, end_time: null, notes: "" })) },
    { ...item("hotel"), title: scenario.hotel, check_in: scenario.dates[0], check_out: scenario.dates[2], check_in_time: "15:00", check_out_time: "11:00", unit_price: "27000", calculation_mode: "fixed" },
    { ...item("excursion", second), title: scenario.activity, start_time: "10:00", end_time: "11:00", unit_price: "1000", calculation_mode: "fixed" },
  ];
  trip.notes = [{ id: crypto.randomUUID(), text: scenario.note }];
  trip.tasks = [{ id: crypto.randomUUID(), text: scenario.task, done: false }];
  trip.contacts = [{ id: crypto.randomUUID(), name: scenario.contact, role: "Отель", details: "Связаться с отелем" }];
  trip.client_note = scenario.intro;
  return trip;
}
