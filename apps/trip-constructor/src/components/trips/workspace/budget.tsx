"use client";
import { BrandDate, BrandSelect } from "../brand-fields";
import { useEffect, useState } from "react";
import { FormProvider, useForm, useWatch } from "react-hook-form";
import Decimal from "decimal.js";
import { ArrowUpRight } from "lucide-react";
import type { Calculation, CurrencyRateInput, ItemInput, TripDocument, TripInput } from "@/lib/contracts";
import { calculateTrip } from "@/lib/pricing";
import { formatDate, formatMoney, itemLabels } from "@/lib/trip-ui";
import { CostSection } from "../event-editor-shared";
import { ErrorNotice, Field } from "../ui";
import { useRememberForm } from "./form-drafts";
import styles from "./budget.module.css";

export function ConfirmedBudget({ document }: { document: TripDocument }) {
  const calculation = document.calculation;
  const money = (value: string) => formatMoney(value, document.base_currency);
  return <details className={styles.confirmed} open><summary>Подтверждённый расчёт версии {document.version}</summary>
    <dl><div><dt>Себестоимость группы</dt><dd>{money(calculation.cost_total)}</dd></div><div><dt>Себестоимость на человека</dt><dd>{money(calculation.cost_per_person)}</dd></div><div><dt>Цена продажи группы</dt><dd>{money(calculation.client_price)}</dd></div><div><dt>Цена продажи на человека</dt><dd>{money(new Decimal(calculation.client_price).div(document.participants).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2))}</dd></div><div><dt>Прибыль</dt><dd>{money(calculation.profit)}</dd></div><div><dt>Фактическая маржинальность</dt><dd>{calculation.actual_margin_percent} %</dd></div></dl>
    <h3>По типам</h3><dl>{Object.entries(calculation.by_type).map(([type, amount]) => <div key={type}><dt>{itemLabels[type as keyof typeof itemLabels]}</dt><dd>{money(amount)}</dd></div>)}</dl>
    <h3>По дням</h3><dl>{calculation.days.map(day => <div key={day.day_id}><dt>{formatDate(day.date, true)}</dt><dd>{money(day.total)}</dd></div>)}<div><dt>Общие расходы</dt><dd>{money(calculation.general_total)}</dd></div></dl>
    <h3>Позиции</h3><dl>{calculation.items.map(cost => { const item = document.items.find(value => value.id === cost.id); return <div key={cost.id}><dt>{item?.title ?? "Позиция"} {item?.price_pending ? "· цена уточняется" : item && !item.included ? "· исключено" : ""}</dt><dd>{item?.price_pending ? "—" : `${money(cost.normalized_amount)}${item && item.currency !== document.base_currency ? ` · ${formatMoney(cost.original_amount, item.currency)} × ${cost.rate_used}` : ""}`}</dd></div>; })}</dl>
  </details>;
}

export function Budget({ trip, calculation, version, provisional, onRates, onOpenItem, onEditCost, onChange }: {
  trip: TripInput; calculation: Calculation | null; version: number; provisional: boolean;
  onRates: () => void; onOpenItem: (id: string) => void; onEditCost: (item: ItemInput) => void; onChange: (patch: Partial<TripInput>) => void;
}) {
  const money = (value?: string) => value === undefined ? "—" : formatMoney(value, trip.base_currency);
  const groups = [{ label: "Транспорт", types: ["flight", "train_bus", "transfer", "rental"] }, { label: "Проживание", types: ["hotel"] }, { label: "Впечатления", types: ["excursion", "activity"] }, { label: "Другое", types: ["insurance", "meal", "other"] }] as const;
  return <section className={styles.budget} aria-label="Бюджет поездки">
    <header><div><h1>Бюджет поездки</h1><p role="status">{provisional ? `Предварительный расчёт · подтверждена версия ${version}` : `Подтверждённая версия ${version}`}</p></div><button type="button" className="secondary-button" onClick={onRates}>Валюты и курсы</button></header>
    <div className={styles.summary}>
      <div><span>Себестоимость группы</span><strong>{money(calculation?.cost_total)}</strong><small>{trip.participants} участников</small></div>
      <div><span>Себестоимость на человека</span><strong>{money(calculation?.cost_per_person)}</strong><small>Средняя себестоимость</small></div>
    </div>
    <div className={styles.overview}>
      <section className={styles.overviewPanel} aria-label="Структура расходов"><h2>Структура расходов</h2>
        {groups.map(group => {
          const amount = calculation ? group.types.reduce((sum, type) => sum.plus(calculation.by_type[type]), new Decimal(0)) : null;
          const total = calculation ? new Decimal(calculation.cost_total) : null;
          const share = amount && total?.gt(0) ? amount.div(total).mul(100).toNumber() : 0;
          return <div className={styles.groupRow} key={group.label}><div><span>{group.label}</span><strong>{amount ? money(amount.toFixed(2)) : "—"}</strong></div>
            <progress aria-label={group.label} value={share} max={100} /></div>;
        })}
      </section>
      <section className={styles.overviewPanel} aria-label="Цены уточняются"><h2>Цены уточняются <small>{trip.items.filter(item => item.price_pending).length}</small></h2>
        <p>{trip.items.some(item => item.price_pending) ? "Эти позиции пока не входят в итог." : "Нет позиций с неподтверждённой ценой."}</p>
        {trip.items.filter(item => item.price_pending).map(item => <button type="button" className={styles.pending} key={item.id} onClick={() => onOpenItem(item.id)}><span><strong>{item.title}</strong><small>{itemLabels[item.type]} · Цена уточняется</small></span><ArrowUpRight size={17} aria-hidden /></button>)}
      </section>
    </div>
    <details className={styles.sale}><summary>Цена продажи и прибыль</summary><div className={styles.saleRows}>
      <p><span>Цена продажи группы</span><strong>{money(calculation?.client_price)}</strong></p>
      <p><span>Цена продажи на человека</span><strong>{calculation ? money(new Decimal(calculation.client_price).div(trip.participants).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2)) : "—"}</strong></p>
      <p><span>Прибыль</span><strong>{money(calculation?.profit)}</strong></p>
      <p><span>Маржинальность</span><strong>{calculation ? `${calculation.actual_margin_percent} %` : "—"}</strong></p>
    </div></details>
    <div className={styles.pricing}><Field label="Способ расчёта цены"><BrandSelect value={trip.pricing_mode} onChange={event => onChange({ pricing_mode: event.target.value as TripInput["pricing_mode"] })}><option value="markup">Наценка</option><option value="target_margin">Целевая маржинальность</option></BrandSelect></Field><Field label={trip.pricing_mode === "markup" ? "Наценка, %" : "Целевая маржинальность, %"}><input inputMode="decimal" value={trip.pricing_percent} onChange={event => onChange({ pricing_percent: event.target.value })} /></Field></div>
    <details open><summary>Состав расходов</summary><div className={styles.groups}>{groups.map(group => <section key={group.label}><h3>{group.label} · {calculation ? money(group.types.reduce((sum, type) => sum.plus(calculation.by_type[type]), new Decimal(0)).toFixed(2)) : "—"}</h3>{group.types.map(type => <p key={type}>{itemLabels[type]} <strong>{money(calculation?.by_type[type])}</strong></p>)}</section>)}</div></details>
    <details open><summary>Расходы по дням и общие расходы</summary><div className={styles.rows}>{calculation?.days.map(day => <p key={day.day_id}><span>{formatDate(day.date, true)}</span><strong>{money(day.total)}</strong></p>)}<p><span>Общие расходы</span><strong>{money(calculation?.general_total)}</strong></p></div></details>
    <details open><summary>Позиции и быстрые правки</summary><div className={styles.rows}>{trip.items.map(item => { const cost = calculation?.items.find(entry => entry.id === item.id); return <div key={item.id} className={styles.item}><button type="button" className={styles.itemLink} onClick={() => onOpenItem(item.id)}><strong>{item.title}</strong><small>{itemLabels[item.type]} · {item.price_pending ? "Цена уточняется" : item.included ? "В смете" : "Исключено"}</small>{cost && !item.price_pending && <small>{money(cost.normalized_amount)}{item.currency !== trip.base_currency && ` · ${formatMoney(cost.original_amount, item.currency)} × ${cost.rate_used}`}</small>}</button><button type="button" className="secondary-button" onClick={() => onEditCost(item)}>Изменить цену</button></div>; })}{!trip.items.length && <p>Пока нет расходов.</p>}</div></details>
    <details><summary>Ручные курсы</summary><div className={styles.rows}><p>1 {trip.base_currency} = 1 {trip.base_currency}</p>{trip.rates.filter(rate => rate.currency !== trip.base_currency).map(rate => <p key={rate.currency}>1 {rate.currency} = {rate.rate} {trip.base_currency}</p>)}</div><button type="button" className="text-link" onClick={onRates}>Изменить курсы</button></details>
  </section>;
}

function pricedItem(values: ItemInput, initial: ItemInput, trip: TripInput): ItemInput {
  const result = { ...values, unit_price: values.unit_price === "" ? "0" : values.unit_price, included: values.price_pending ? false : values.included };
  if (result.type === "hotel" && result.check_in && result.check_out && (result.check_in !== initial.check_in || result.check_out !== initial.check_out || result.calculation_mode !== initial.calculation_mode)) {
    if (initial.day_id && result.check_in !== initial.check_in) result.day_id = trip.days.find(day => day.date === result.check_in)?.id ?? null;
    if (result.calculation_mode === "per_person_per_day") result.duration_days = (Date.parse(`${result.check_out}T00:00:00Z`) - Date.parse(`${result.check_in}T00:00:00Z`)) / 86400000;
  }
  return result;
}

export function QuickCostForm({ initial, trip, onSave, onCancel, onDirtyChange }: { initial: ItemInput; trip: TripInput; onSave: (item: ItemInput, rate?: CurrencyRateInput) => void; onCancel: () => void; onDirtyChange: (dirty: boolean) => void }) {
  const form = useForm<ItemInput>({ defaultValues: initial });
  const item = useWatch({ control: form.control }) as ItemInput;
  const initialRate = trip.rates.find(entry => entry.currency === initial.currency)?.rate ?? "";
  const [rate, setRate] = useState(initialRate), [error, setError] = useState<unknown>(null);
  const changed = form.formState.isDirty || rate !== initialRate;
  const confirmApply = useRememberForm(changed, { kind: "item", item, rate, typeChosen: true });
  useEffect(() => { onDirtyChange(changed); }, [changed, onDirtyChange]);
  const rates = item.currency === trip.base_currency ? trip.rates : [...trip.rates.filter(entry => entry.currency !== item.currency), ...(rate ? [{ currency: item.currency, rate }] : [])];
  const previewItem = pricedItem(item, initial, trip);
  let calculation = null;
  try { calculation = calculateTrip({ ...trip, rates, items: [previewItem] }).items[0]; } catch { /* An incomplete form has no estimate. */ }
  return <FormProvider {...form}><form className="trip-form" onSubmit={form.handleSubmit(values => { try {
    const saved = pricedItem(values, initial, trip);
    calculateTrip({ ...trip, rates, items: [saved] });
    if (confirmApply()) onSave(saved, item.currency !== trip.base_currency && rate !== trip.rates.find(entry => entry.currency === item.currency)?.rate ? { currency: item.currency, rate } : undefined);
  } catch (e) { setError(e); } })}>
    {(item.calculation_mode === "hotel" || item.type === "hotel") && <div className="form-grid"><Field label="Заезд"><BrandDate {...form.register("check_in")} /></Field><Field label="Выезд"><BrandDate {...form.register("check_out")} /></Field></div>}
    <CostSection item={{ ...previewItem, unit_price: item.unit_price }} initial={initial} trip={trip} typeChosen calculation={calculation} rate={rate} setRate={setRate} compact config={item.type === "hotel" ? { priceLabel: "Цена номера за ночь", basicModes: ["hotel", "per_person_per_day", "manual"], pendingPrice: true } : { priceLabel: "Цена за единицу", pendingPrice: true }} />
    {!!error && <ErrorNotice error={error} />}<div className="form-actions"><button type="button" className="secondary-button" onClick={onCancel}>Отмена</button><button className="primary-button">Применить стоимость</button></div>
  </form></FormProvider>;
}
