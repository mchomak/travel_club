"use client";
import { BrandDate, BrandSelect } from "./brand-fields";
import { useRecoveredForm, useRememberForm } from "./workspace/form-drafts";
import { useEffect, useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import type { TripCreate } from "@/lib/contracts";
import { currencies, statusLabels } from "@/lib/trip-ui";
import { Field, ErrorNotice } from "./ui";
import { PhotoField } from "./photo-field";

const schema = z.object({ cover_photo_id: z.string().nullable().optional(), internal_title: z.string().trim().min(1, "Укажите название").max(200), client_title: z.string().max(200), start_date: z.string().min(1, "Укажите дату"), end_date: z.string().min(1, "Укажите дату"), participants: z.number().int().min(1, "Нужен хотя бы один участник").max(10000), base_currency: z.string().regex(/^[A-Z]{3}$/, "Три латинские буквы, например RUB"), internal_note: z.string().max(10000), client_note: z.string().max(10000), status: z.enum(["draft", "ready", "archived"]), pricing_mode: z.enum(["markup", "target_margin"]), pricing_percent: z.string().regex(/^\d+(\.\d{1,4})?$/, "Введите неотрицательный процент") }).refine(t => t.end_date >= t.start_date, { path: ["end_date"], message: "Окончание не может быть раньше начала" });

export function TripForm({ initial, onSubmit, action, onCancel, onDirtyChange, variant = "full", showDates = true }: { variant?: "full" | "basic"; initial: TripCreate; onSubmit: (values: TripCreate) => Promise<void> | void; action: string; onCancel?: () => void; onDirtyChange?: (dirty: boolean) => void; showDates?: boolean }) {
  const recovered = useRecoveredForm("settings");
  const { register, handleSubmit, control, formState: { errors, isSubmitting, isDirty } } = useForm<TripCreate>({ defaultValues: recovered?.values ?? initial, resolver: zodResolver(schema) });
  const changed = isDirty || !!recovered;
  const fields = useWatch({ control });
  const { cover_photo_id, internal_title, client_title, start_date, end_date, participants, base_currency,
    internal_note, client_note, status, pricing_mode, pricing_percent } = fields as TripCreate;
  const confirmApply = useRememberForm(changed, { kind: "settings", values: { cover_photo_id, internal_title, client_title, start_date, end_date,
    participants, base_currency, internal_note, client_note, status, pricing_mode, pricing_percent } });
  useEffect(() => { onDirtyChange?.(changed); }, [changed, onDirtyChange]);
  const basic = variant === "basic";
  const Advanced = basic ? "details" : "div";
  const base = useWatch({ control, name: "base_currency" });
  const [error, setError] = useState<unknown>(null);
  return <form onSubmit={handleSubmit(async values => { setError(null); try { if (!confirmApply()) return; await onSubmit(basic ? { ...values, status: "draft" } : values); } catch (e) { setError(e); } })} className="trip-form">
    <div className="form-grid"><Field label="Название поездки" error={errors.internal_title?.message} wide><input autoFocus {...register("internal_title")} placeholder="Например, неделя в Японии" aria-invalid={!!errors.internal_title} /></Field>
      {showDates && <><Field label="Начало" error={errors.start_date?.message}><BrandDate {...register("start_date")} /></Field><Field label="Окончание" error={errors.end_date?.message}><BrandDate {...register("end_date")} /></Field></>}
      <Field label="Участники" error={errors.participants?.message}><input type="number" min="1" max="10000" {...register("participants", { valueAsNumber: true })} /></Field><Field label="Базовая валюта" hint="В ней считаем итог поездки" error={errors.base_currency?.message}><input list="base-currencies" maxLength={3} readOnly={!basic} {...register("base_currency", { setValueAs: (v: string) => v.toUpperCase() })} /><datalist id="base-currencies">{currencies.map(c => <option key={c}>{c}</option>)}</datalist></Field>
      {base !== initial.base_currency && <p className="field-wide finance-warning" role="status">Курсы нужно ввести заново: теперь они означают стоимость одной единицы иностранной валюты в {base || "новой базовой валюте"}. Прежние курсы будут сброшены.</p>}
      <Advanced className="field-wide">{basic && <summary>Дополнительные параметры</summary>}<div className="form-grid">
      <Field label="Название для клиента" hint="Если оставить пустым, клиент увидит «Ваше путешествие»" wide><input {...register("client_title")} /></Field>
      <Controller control={control} name="cover_photo_id" render={({ field }) =>
        <PhotoField label="Фото обложки" name={field.name} value={field.value} onChange={field.onChange} />} />
      {!basic && <Field label="Статус"><BrandSelect {...register("status")}>{Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</BrandSelect></Field>}
      <Field label="Как определяем цену"><BrandSelect {...register("pricing_mode")}><option value="markup">Наценка к себестоимости</option><option value="target_margin">Целевая маржинальность</option></BrandSelect></Field>
      <Field label="Процент" hint="Наценка: доля от затрат. Маржинальность: доля прибыли в цене." error={errors.pricing_percent?.message}><input inputMode="decimal" {...register("pricing_percent")} /></Field>
      <Field label="Заметка для клиента" wide><textarea rows={3} {...register("client_note")} /></Field><Field label="Внутренняя заметка" hint="Видна только команде" wide><textarea rows={3} {...register("internal_note")} /></Field></div></Advanced></div>
    {!!error && <ErrorNotice error={error} />}
    <div className="form-actions">{onCancel && <button type="button" className="secondary-button" onClick={onCancel}>Отмена</button>}<button className="primary-button" disabled={isSubmitting}>{isSubmitting ? "Сохраняем…" : action}</button></div>
  </form>;
}
