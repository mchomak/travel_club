import { createContext, useContext, useEffect, useRef, useState } from "react";
import type { CurrencyRateInput, DayInput, ItemInput, TripCreate, TripInput } from "@/lib/contracts";
import type { AirportKind } from "@/lib/calendar";

export type FormDraft = (
  | { kind: "settings"; values: TripCreate }
  | { kind: "day"; values: DayInput }
  | { kind: "rates"; rates: CurrencyRateInput[]; code: string }
  | { kind: "dates"; values: { mode: "range" | "shift"; start: string; end: string } }
  | { kind: "airport"; itemId: string; boundary: AirportKind; date: string; time: string }
  | { kind: "item"; item: ItemInput; rate: string; typeChosen: boolean }
) & { baseline?: Record<string, unknown> };

export function formLabel(form: FormDraft) {
  switch (form.kind) {
    case "settings": return "Параметры поездки";
    case "rates": return "Валюты и курсы";
    case "dates": return "Даты поездки";
    case "day": return `День · ${form.values.date}`;
    case "airport": return "Время в аэропорту";
    case "item": return form.item.title || "Новое событие";
  }
}

// One form can be active at a time. A recovered form gets its original slot,
// independent of the item's identity and of other abandoned forms for that item.
export const FormDraftContext = createContext<{
  draft: TripInput;
  recovered?: FormDraft;
  write: (form: FormDraft | null) => void;
} | null>(null);

export function useRecoveredForm<K extends FormDraft["kind"]>(kind: K) {
  const form = useContext(FormDraftContext)?.recovered;
  return form?.kind === kind ? form as Extract<FormDraft, { kind: K }> : undefined;
}

// Compare only the affected fields. Never checkpoint an entire second trip for a form.
function basis(trip: TripInput, form: FormDraft): Record<string, unknown> {
  const { start_date, end_date, participants, base_currency, rates } = trip;
  switch (form.kind) {
    case "settings": return Object.fromEntries(Object.keys(form.values).map(key => [key, trip[key as keyof TripCreate]]));
    case "day": return { ...trip.days.find(day => day.id === form.values.id) };
    case "rates": return { base_currency, rates };
    case "dates": return { start_date, end_date };
    case "airport": return { ...trip.items.find(item => item.id === form.itemId) };
    case "item": return {
      start_date, end_date, participants, base_currency, rates,
      ...trip.items.find(item => item.id === form.item.id),
    };
  }
}

const fieldLabels: Record<string, string> = {
  unit_price: "Цена", participants: "Участники", base_currency: "Базовая валюта", rates: "Курсы",
  title: "Название", internal_title: "Название поездки", currency: "Валюта цены",
  start_date: "Начало", end_date: "Окончание", pricing_percent: "Процент", quantity: "Количество",
};

export function useRememberForm(dirty: boolean, form: FormDraft) {
  const context = useContext(FormDraftContext);
  const write = context?.write;
  const [baseline] = useState(() => context?.recovered?.baseline ?? (context && basis(context.draft, form)));
  const previous = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!write) return;
    const next = dirty ? JSON.stringify(form) : undefined;
    if (next === previous.current) return;
    previous.current = next;
    write(dirty ? { ...form, baseline: baseline ?? undefined } : null);
  }, [dirty, form, write, baseline]);

  return () => {
    if (!context || !baseline) return true;
    const current = basis(context.draft, form);
    const changed = [...new Set([...Object.keys(baseline), ...Object.keys(current)])]
      .filter(field => JSON.stringify(current[field]) !== JSON.stringify(baseline[field]));
    if (!changed.length) return true;
    const details = changed.map(field => `${fieldLabels[field] ?? field} · ${JSON.stringify(current[field]) ?? "удалено"}`);
    return window.confirm(["Пока форма была открыта, поездка изменилась. Сейчас в ней", ...details,
      "Применить форму? Её значения могут заменить эти изменения."].join("\n"));
  };
}
