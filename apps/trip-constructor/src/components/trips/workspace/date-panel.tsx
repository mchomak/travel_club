import { BrandDate } from "../brand-fields";
import { useEffect, useState } from "react";
import type { TripInput } from "@/lib/contracts";
import { changeProgramRange, programRangeImpact, shiftedProgramEnd, shiftProgram } from "@/lib/program-dates";
import { formatDate } from "@/lib/trip-ui";
import { Field } from "../ui";
import { useRecoveredForm, useRememberForm } from "./form-drafts";
import styles from "./workspace.module.css";

export function DatePanel({ draft, onChange, onCancel, onDirtyChange }: {
  draft: TripInput;
  onChange: (draft: TripInput, confirmRemoval: boolean) => void;
  onCancel: () => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const recovered = useRecoveredForm("dates");
  const [values, setValues] = useState(() => recovered?.values ?? {
    mode: "range" as const, start: draft.start_date, end: draft.end_date,
  });
  const [reviewed, setReviewed] = useState<string | null>(null);
  const [error, setError] = useState("");
  const { mode, start, end } = values;
  const dirty = !!recovered || start !== draft.start_date || (mode === "range" && end !== draft.end_date);
  const confirmApply = useRememberForm(dirty, { kind: "dates", values });
  useEffect(() => { onDirtyChange(dirty); }, [dirty, onDirtyChange]);
  const { removedDays, removedItems } = mode === "range" && start && end >= start
    ? programRangeImpact(draft, start, end) : { removedDays: [], removedItems: [] };
  const removalSignature = JSON.stringify([removedDays, removedItems]);
  const needsConfirmation = removedDays.length > 0 && reviewed !== removalSignature;
  let shiftedEnd = "";
  if (mode === "shift" && start) {
    try { shiftedEnd = shiftedProgramEnd(draft, start); } catch { /* Report the invalid date on submit. */ }
  }
  const update = (patch: Partial<typeof values>) => {
    setValues(current => ({ ...current, ...patch }));
    setReviewed(null);
    setError("");
  };
  return <form className="trip-form" onSubmit={event => {
    event.preventDefault();
    if (!dirty || needsConfirmation) return;
    try {
      const next = mode === "shift" ? shiftProgram(draft, start) : changeProgramRange(draft, start, end).next;
      if (confirmApply()) onChange(next, removedDays.length > 0);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Проверьте даты поездки");
    }
  }}>
    <div className="form-grid">
      <fieldset className={`field-wide space-y-2 ${styles.dateModes}`}>
        <legend>Что сделать с датами?</legend>
        <label className="flex min-h-11 items-center gap-2"><input type="radio" name="date-action" checked={mode === "range"} onChange={() => update({ mode: "range" })} />Изменить диапазон</label>
        <label className="flex min-h-11 items-center gap-2"><input type="radio" name="date-action" checked={mode === "shift"} onChange={() => update({ mode: "shift" })} />Перенести программу</label>
      </fieldset>
      <Field label={mode === "shift" ? "Новое начало" : "Начало поездки"}><BrandDate required value={start} onChange={event => update({ start: event.target.value })} /></Field>
      {mode === "range" ? <Field label="Окончание поездки"><BrandDate required min={start} value={end} onChange={event => update({ end: event.target.value })} /></Field>
        : <p className="self-end">Новое окончание · {shiftedEnd ? formatDate(shiftedEnd) : "—"}</p>}
    </div>
    {mode === "shift" && <p className="finance-warning my-3">Дни и проживание сдвинутся вместе. Местное время и введённые смещения UTC сохранятся. Сверьте их и актуальность маршрутов на новые даты. Длительность можно изменить в режиме «Изменить диапазон».</p>}
    {removedDays.length > 0 && <div className="finance-warning my-3">
      <p>Из программы будут удалены дни и их содержимое.</p>
      <ul className="my-2 list-disc pl-5">{removedDays.map(day => <li key={day.id}>{formatDate(day.date, true)}{day.title ? ` · ${day.title}` : ""}</li>)}</ul>
      {removedItems.length > 0 && <ul className="my-2 list-disc pl-5">{removedItems.map(item => <li key={item.id}>{item.title}</li>)}</ul>}
      <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={!needsConfirmation} onChange={event => setReviewed(event.target.checked ? removalSignature : null)} />Подтверждаю удаление</label>
    </div>}
    {error && <p role="alert">{error}</p>}
    <div className="form-actions">
      <button type="button" className="secondary-button" onClick={onCancel}>Отмена</button>
      <button className="primary-button" disabled={!dirty || needsConfirmation}>Применить даты</button>
    </div>
  </form>;
}
