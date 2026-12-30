"use client";

import { useEffect, useId, useRef, useState, type ComponentProps, type Ref } from "react";
import { createPortal } from "react-dom";
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import styles from "./brand-fields.module.css";

function assignRef<T>(ref: Ref<T> | undefined, node: T | null) {
  if (typeof ref === "function") ref(node);
  else if (ref) ref.current = node;
}
function placePopup(trigger: HTMLElement, preferredWidth: number, preferredHeight: number) {
  const anchor = trigger.getBoundingClientRect();
  let dialog = trigger.parentElement;
  while (dialog) { const transform = getComputedStyle(dialog).transform; if (transform && transform !== "none") break; dialog = dialog.parentElement; }
  const transformed = !!dialog;
  const bounds = dialog ? dialog.getBoundingClientRect() : { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
  const width = Math.min(preferredWidth, Math.max(0, bounds.right - bounds.left - 16));
  const height = Math.min(preferredHeight, Math.max(0, bounds.bottom - bounds.top - 16));
  const left = Math.max(bounds.left + 8, Math.min(anchor.left, bounds.right - width - 8));
  const top = Math.max(bounds.top + 8, anchor.bottom + height > bounds.bottom && anchor.top - height >= bounds.top ? anchor.top - height : Math.min(anchor.bottom + 4, bounds.bottom - height - 8));
  return { left: left - (transformed ? bounds.left : 0) + (dialog?.scrollLeft ?? 0), top: top - (transformed ? bounds.top : 0) + (dialog?.scrollTop ?? 0), width, maxHeight: height };
}
function iso(date: Date) { return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`; }
function parse(value: string) { const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value); return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : new Date(); }

export function BrandDate({ ref, type: _type, dateDisplay, ...props }: ComponentProps<"input"> & { dateDisplay?: string }) {
  void _type;
  const input = useRef<HTMLInputElement>(null);
  const [portal, setPortal] = useState<Element | null>(null);
  const [selectedDate, setSelectedDate] = useState(String(props.value ?? props.defaultValue ?? ""));
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(() => parse(String(props.value ?? props.defaultValue ?? "")));
  const [position, setPosition] = useState({ top: 0, left: 0, width: 308, maxHeight: 370 });
  useEffect(() => {
    if (!open) return;
    function place() { if (trigger.current) setPosition(placePopup(trigger.current, 308, 370)); }
    function outside(event: PointerEvent) { if (!popup.current?.contains(event.target as Node) && !trigger.current?.contains(event.target as Node)) setOpen(false); }
    function escape(event: KeyboardEvent) { if (event.key === "Escape" && !popup.current?.querySelector('[role="listbox"]')) { event.preventDefault(); setOpen(false); trigger.current?.focus(); } }
    place(); window.addEventListener("resize", place); window.addEventListener("scroll", place, true); document.addEventListener("pointerdown", outside); document.addEventListener("keydown", escape);
    return () => { window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [open]);
  useEffect(() => { if (open && portal) (popup.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]:not(:disabled)') ?? popup.current?.querySelector<HTMLButtonElement>('[data-date]:not(:disabled)'))?.focus(); }, [open, portal]);
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const offset = (first.getDay() + 6) % 7;
  const start = new Date(first.getFullYear(), first.getMonth(), 1 - offset);
  const dates = Array.from({ length: 42 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
  function choose(value: string) {
    const node = input.current;
    if (!node) return;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(node, value);
    node.dispatchEvent(new Event("input", { bubbles: true }));
    node.dispatchEvent(new Event("change", { bubbles: true }));
    setOpen(false); trigger.current?.focus();
  }
  return <span className={styles.date} data-formatted={dateDisplay ? true : undefined}>
    <input {...props} type="date" onChange={event => { setSelectedDate(event.target.value); props.onChange?.(event); }} ref={node => { input.current = node; assignRef(ref, node); }} />
    {dateDisplay && <span aria-hidden className={styles.dateDisplay}>{dateDisplay}</span>}
    <button ref={trigger} className={styles.dateTrigger} type="button" aria-label="Открыть календарь" aria-expanded={open} disabled={props.disabled} onClick={() => { if (!open) { setMonth(parse(input.current?.value ?? "")); setSelectedDate(input.current?.value ?? ""); setPortal(trigger.current?.closest('[role="dialog"]') ?? document.body); } setOpen(!open); }}><CalendarDays size={18} aria-hidden /></button>
    {open && portal && createPortal(<div ref={popup} data-brand-popup role="dialog" aria-label="Выбор даты" className={styles.calendar} style={position}>
      <div className={styles.calendarHead}><button type="button" aria-label="Предыдущий месяц" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}><ChevronLeft size={18} /></button>
      <BrandSelect aria-label="Месяц" displayLabel={new Intl.DateTimeFormat("ru", { month: "long" }).format(month)} value={String(month.getMonth())} onChange={event => setMonth(new Date(month.getFullYear(), Number(event.target.value), 1))}>{Array.from({ length: 12 }, (_, index) => <option key={index} value={index}>{new Intl.DateTimeFormat("ru", { month: "long" }).format(new Date(2028, index, 1))}</option>)}</BrandSelect>
      <input aria-label="Год" type="number" min="1" max="9999" key={month.getFullYear()} defaultValue={month.getFullYear()} onBlur={event => { const year = Number(event.target.value); if (year >= 1 && year <= 9999) setMonth(new Date(year, month.getMonth(), 1)); else event.target.value = String(month.getFullYear()); }} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); } }} />
      <button type="button" aria-label="Следующий месяц" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}><ChevronRight size={18} /></button></div>
      <div className={styles.week}>{["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"].map(day => <span key={day}>{day}</span>)}</div>
      <div className={styles.grid} onKeyDown={event => {
        const delta = ({ ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 } as Record<string, number>)[event.key];
        const target = event.target as HTMLElement;
        if (!delta || !target.dataset.date) return;
        event.preventDefault();
        const next = parse(target.dataset.date); next.setDate(next.getDate() + delta);
        const value = iso(next);
        if ((props.min && value < String(props.min)) || (props.max && value > String(props.max))) return;
        if (next.getMonth() !== month.getMonth()) setMonth(new Date(next.getFullYear(), next.getMonth(), 1));
        requestAnimationFrame(() => popup.current?.querySelector<HTMLButtonElement>(`[data-date="${value}"]`)?.focus());
      }}>{dates.map(date => { const value = iso(date); return <button type="button" key={value} data-date={value} aria-label={new Intl.DateTimeFormat("ru", { day: "numeric", month: "long", year: "numeric" }).format(date).replace(" г.", "")} aria-pressed={selectedDate === value} disabled={!!(props.min && value < String(props.min) || props.max && value > String(props.max))} className={date.getMonth() !== month.getMonth() ? styles.outside : undefined} onClick={() => choose(value)}>{date.getDate()}</button>; })}</div>
    </div>, portal)}
  </span>;
}

type Choice = { value: string; label: string; disabled: boolean };
export function BrandSelect({ ref, children, id, displayLabel, ...props }: ComponentProps<"select"> & { displayLabel?: string }) {
  const native = useRef<HTMLSelectElement>(null);
  const [portal, setPortal] = useState<Element | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const [choices, setChoices] = useState<Choice[]>([]);
  const [selected, setSelected] = useState(String(props.value ?? props.defaultValue ?? ""));
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState("");
  const [position, setPosition] = useState({ top: 0, left: 0, width: 200, maxHeight: 256 });
  const listId = useId();
  useEffect(() => {
    const node = native.current;
    if (!node) return;
    const next = Array.from(node.options, option => ({ value: option.value, label: option.text, disabled: option.disabled || !!(option.parentElement instanceof HTMLOptGroupElement && option.parentElement.disabled) }));
    setChoices(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next);
    setSelected(node.value);
    const enclosing = node.closest("label");
    if (enclosing) setLabel(Array.from(enclosing.childNodes).filter(child => child.nodeType === Node.TEXT_NODE).map(child => child.textContent?.trim()).join(" ").trim());
  }, [children, props.value, props.defaultValue]);
  useEffect(() => {
    if (!open) return;
    function place() { if (trigger.current) setPosition(placePopup(trigger.current, Math.max(trigger.current.getBoundingClientRect().width, 180), 256)); }
    function outside(event: PointerEvent) { if (!popup.current?.contains(event.target as Node) && !trigger.current?.contains(event.target as Node)) setOpen(false); }
    function escape(event: KeyboardEvent) { if (event.key === "Escape") { event.preventDefault(); setOpen(false); trigger.current?.focus(); } }
    place(); window.addEventListener("resize", place); window.addEventListener("scroll", place, true); document.addEventListener("pointerdown", outside); document.addEventListener("keydown", escape);
    return () => { window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [open]);
  function show() { setPortal(trigger.current?.closest('[role="dialog"]') ?? document.body); setActive(Math.max(0, choices.findIndex(choice => choice.value === selected))); setOpen(true); }
  function choose(index: number) {
    const choice = choices[index], node = native.current;
    if (!choice || choice.disabled || !node) return;
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set?.call(node, choice.value);
    node.dispatchEvent(new Event("change", { bubbles: true }));
    setSelected(choice.value); setOpen(false); trigger.current?.focus();
  }
  function move(direction: number) { let next = active; for (let i = 0; i < choices.length; i++) { next = Math.max(0, Math.min(choices.length - 1, next + direction)); if (!choices[next]?.disabled) break; } setActive(next); popup.current?.querySelectorAll('[role="option"]')[next]?.scrollIntoView?.({ block: "nearest" }); }
  return <span className={styles.select}>
    <select {...props} ref={node => { native.current = node; if (node) node.focus = () => trigger.current?.focus(); assignRef(ref, node); }} aria-hidden="true" aria-label={undefined} aria-labelledby={undefined} aria-describedby={undefined} tabIndex={-1} className={styles.nativeSelect}>{children}</select>
    <button id={id} ref={trigger} type="button" role="combobox" aria-label={props["aria-label"] || label || undefined} aria-labelledby={props["aria-labelledby"]} aria-describedby={props["aria-describedby"]} aria-invalid={props["aria-invalid"]} aria-expanded={open} aria-haspopup="listbox" aria-controls={open ? listId : undefined} aria-activedescendant={open ? `${listId}-${active}` : undefined} disabled={props.disabled} className={styles.selectTrigger} onBlur={() => native.current?.dispatchEvent(new FocusEvent("focusout", { bubbles: true }))} onClick={() => open ? setOpen(false) : show()} onKeyDown={event => {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); if (!open) show(); else move(event.key === "ArrowDown" ? 1 : -1); }
      else if (open && event.key === "Enter") { event.preventDefault(); choose(active); }
      else if (open && event.key === "Tab") setOpen(false);
    }}>{displayLabel ?? choices.find(choice => choice.value === selected)?.label ?? "Выберите"}<ChevronDown size={18} aria-hidden /></button>
    {open && portal && createPortal(<div ref={popup} data-brand-popup id={listId} role="listbox" className={styles.options} style={position}>{choices.map((choice, index) => <button type="button" role="option" id={`${listId}-${index}`} key={`${choice.value}-${index}`} aria-selected={choice.value === selected} disabled={choice.disabled} className={index === active ? styles.active : undefined} onMouseMove={() => setActive(index)} onClick={() => choose(index)}>{choice.label}</button>)}</div>, portal)}
  </span>;
}
