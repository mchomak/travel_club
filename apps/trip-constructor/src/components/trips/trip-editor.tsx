"use client";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Decimal from "decimal.js";
import { ArrowLeft, CalendarDays, ChevronRight, ClipboardCheck, Eye, FileJson, List, Map as MapIcon, NotebookPen, Plus, Save, Settings2, Wallet } from "lucide-react";
import styles from "./workspace/workspace.module.css";
import type { Calculation, CurrencyRateInput, ItemInput, ItemSubtype, ItemType, TripDocument, TripInput } from "@/lib/contracts";
import { ApiError } from "@/lib/api";
import { DraftSession, findDraft, openDraft } from "@/lib/draft-session";
import { calculateTrip, dateList } from "@/lib/pricing";
import { programRangeImpact } from "@/lib/program-dates";
import { reviewTrip } from "@/lib/day-program";
import { buildCalendarEntries, type AirportKind } from "@/lib/calendar";
import { tripApi, tripInput, validationPrompt, type TripValidation } from "@/lib/trips";
import { tripDirection } from "@/lib/trip-direction";
import { serializeTripExport } from "@/lib/trip-export";
import { emptyDay, eventCategories, extraExpenses, formatDate, formatMoney, itemDisplayLabel, newCategoryItem, newItem, statusLabels } from "@/lib/trip-ui";
import { Confirm, ErrorNotice, Loading, Modal, useTripAccount } from "./ui";
import { DraftControls } from "./workspace/draft-controls";
import { FormDraftContext, type FormDraft } from "./workspace/form-drafts";
import { DatePanel } from "./workspace/date-panel";
import { DayView } from "./workspace/day-view";
import { MapView } from "./workspace/map-view";
import { WorkView } from "./workspace/work-view";
import { ClientView } from "./workspace/client-view";
import { TripPreview } from "./preview";
import { Budget, ConfirmedBudget, QuickCostForm } from "./workspace/budget";
import { TripForm } from "./trip-form";
import { ItemForm } from "./item-form";
import { DayForm, Finances, RatesForm } from "./editor-panels";
import { TripCalendar } from "./trip-calendar";
import { AirportBlockForm } from "./airport-block-form";
import { DayRouteMap } from './day-route-map';
import { TripBuilder } from './trip-builder';
import { TravelMaps } from "./travel-maps";
import { TripReimport } from './trip-reimport';
import { ImportSourceLink, TripValidationPanel, ValidationIssueContext, type IssueLocation, type ValidationIssue } from "./trip-validation-panel";
import { flightEditorConfig } from "./flight-editor";

const workspaceSections = [
  ["calendar", "Календарь", CalendarDays], ["day", "День", List], ["review", "Проверка", ClipboardCheck],
  ["map", "Карта", MapIcon], ["notes", "Заметки", NotebookPen], ["client", "Клиентская редакция", Eye], ["budget", "Бюджет", Wallet],
] as const;
type WorkspaceSection = typeof workspaceSections[number][0];
function isWorkspaceSection(value: string | null): value is WorkspaceSection {
  return workspaceSections.some(([id]) => id === value);
}
function workspacePreferences(key: string): { section?: string; day?: string } {
  try { return JSON.parse(localStorage.getItem(key) ?? "null") ?? {}; } catch { return {}; }
}
function workspaceDay(trip: TripInput, requested: string | null, saved?: string): string | null {
  const available = trip.days.filter(day => day.date >= trip.start_date && day.date <= trip.end_date).sort((a, b) => a.date.localeCompare(b.date));
  return available.find(day => day.id === requested)?.id ?? available.find(day => day.id === saved)?.id ?? available[0]?.id ?? null;
}

type ActiveIssue = { issue: ValidationIssue; surface: "item" | "day" | "settings"; location: IssueLocation };

function pointerIndex(value?: string) {
  return value && /^(0|[1-9]\d*)$/.test(value) ? Number(value) : -1;
}

function itemIssueLocation(issue: ValidationIssue, item: ItemInput, [field, stageIndex, stageField]: string[]): IssueLocation {
  if (field === "stages") {
    if (!issue.stage_id && !stageIndex) return { section: "stages" };
    const index = issue.stage_id ? item.stages?.findIndex(stage => stage.id === issue.stage_id) ?? -1 : pointerIndex(stageIndex);
    const stage = item.stages?.[index];
    return stage
      ? { field: `stages.${index}.${stageField ?? "start_time"}`, section: "stages", stageId: stage.id }
      : { section: "stages", unavailable: true };
  }
  const control = issue.code === "missing_exchange_rate" ? "exchange_rate" : field === "price_pending" ? "unit_price" : field;
  const flightSection = item.type === "flight" && flightEditorConfig.sections.find(section => section.fields.some(name => name === field));
  const section = flightSection ? flightSection.id : issue.category === "finance" ? "cost" : issue.category === "schedule" ? "schedule" : "route";
  return { field: control ?? (issue.category === "schedule" ? "start_time" : undefined), section };
}

function canonical(value: unknown): unknown {
  if (typeof value === "string" && /^\d+(\.\d+)?$/.test(value)) return new Decimal(value).toString();
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, canonical(item)]));
  return value;
}
function Editor({ session, initialMode, initialStep, initialDay, workspace }: {
  session: DraftSession; initialMode: "editor" | "builder"; initialStep: number; initialDay?: string; workspace: boolean;
}) {
  const userId = useTripAccount();
  const [mode, setMode] = useState(initialMode);
  const state = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);
  useEffect(() => { session.setScheduleValidation(workspace); }, [session, workspace]);
  const document = state.document;
  const trip = state.draft, router = useRouter();
  const direction = useMemo(() => tripDirection(trip), [trip]);
  const flightHistory = useMemo(() => {
    const places: { countryCode: string; city: string }[] = [], seen = new Set<string>();
    for (const item of trip.items) {
      if (item.type !== "flight") continue;
      for (const [country, rawCity] of [[item.departure_country_code, item.departure_city], [item.arrival_country_code, item.arrival_city]] as const) {
        const countryCode = country?.trim().toUpperCase(), city = rawCity?.trim().slice(0, 120);
        if (!countryCode || !city) continue;
        const key = `${countryCode}\u0000${city.toLocaleLowerCase("ru")}`;
        if (seen.has(key)) continue;
        seen.add(key); places.push({ countryCode, city });
      }
    }
    return places;
  }, [trip.items]);
  const [selected, setSelected] = useState<string | null>(() => {
    if (workspace && typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const saved = workspacePreferences(`travel-club:workspace:${userId}:${document.id}`);
      return workspaceDay(trip, params.get("day"), saved.day);
    }
    return mode === "builder" ? initialDay ?? document.days[0]?.id ?? null : document.days[0]?.id ?? null;
  });
  const workspaceKey = `travel-club:workspace:${userId}:${document.id}`;
  const previousClientSection = useRef<WorkspaceSection>("calendar");
  const [photoBusy, setPhotoBusy] = useState<Set<string>>(() => new Set());
  const [section, setSection] = useState<WorkspaceSection>(() => {
    if (!workspace || typeof window === "undefined") return "calendar";
    const explicit = new URLSearchParams(window.location.search).get("section");
    if (isWorkspaceSection(explicit)) return explicit;
    const saved = workspacePreferences(workspaceKey); return isWorkspaceSection(saved.section ?? null) ? saved.section as WorkspaceSection : "calendar";
  });
  const [step, setStep] = useState(initialStep);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"settings" | "day" | "rates" | "dates" | null>(null), [editing, setEditing] = useState<ItemInput | null>(null), [deleting, setDeleting] = useState<ItemInput | null>(null);
  const [inlineEditing, setInlineEditing] = useState<ItemInput | null>(null);
  const [quickCost, setQuickCost] = useState<ItemInput | null>(null);
  const [editingType, setEditingType] = useState<ItemType | null>(null);
  const [itemPanelOpen, setItemPanelOpen] = useState(false), [requireTypeChoice, setRequireTypeChoice] = useState(false);
  const [airportEditing, setAirportEditing] = useState<{ itemId: string; kind: AirportKind } | null>(null), [airportPanelOpen, setAirportPanelOpen] = useState(false);
  const [dismissedDateError, setDismissedDateError] = useState<Error | null>(null), [previewBusy, setPreviewBusy] = useState(false);
  const rangeImpact = useRef<ReturnType<typeof programRangeImpact> | null>(null);
  const [formDirty, setFormDirty] = useState(false);
  const [workInvalid, setWorkInvalid] = useState(false);
  const [mapDirty, setMapDirty] = useState(false);
  const [discardEditor, setDiscardEditor] = useState<"inline" | "panel" | null>(null);
  const [validationOpen, setValidationOpen] = useState(false), [validation, setValidation] = useState<TripValidation | null>(null);
  const [validationBusy, setValidationBusy] = useState(false), [validationError, setValidationError] = useState("");
  const [validationNeedsRefresh, setValidationNeedsRefresh] = useState(false);
  const validationRequest = useRef<symbol | null>(null);
  const lastAutoValidation = useRef<number | null>(null);
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update(); window.addEventListener("online", update); window.addEventListener("offline", update);
    return () => { window.removeEventListener("online", update); window.removeEventListener("offline", update); };
  }, []);
  const [validationSelection, setValidationSelection] = useState<string[]>([]), [prompt, setPrompt] = useState(""), [promptNotice, setPromptNotice] = useState("");
  const [activeIssue, setActiveIssue] = useState<ActiveIssue | null>(null);
  const formDirtyRef = useRef(false);
  const [formSlot, setFormSlot] = useState<{ id: string; recovered?: FormDraft }>(() => ({ id: crypto.randomUUID() }));
  const remember = useCallback((form: FormDraft | null) => {
    if (form) session.setForm(formSlot.id, form);
    else session.removeForm(formSlot.id);
  }, [formSlot.id, session]);
  const updateFormDirty = useCallback((dirty: boolean) => { formDirtyRef.current = dirty; setFormDirty(dirty); }, []);
  const [navigationNotice, setNavigationNotice] = useState("");
  const [historySaveError, setHistorySaveError] = useState(false);
  const workspaceUrl = useRef(typeof window === "undefined" ? "" : window.location.href);
  const historyChange = useRef(0);
  const pendingHistory = useRef(false);
  const [reimportOpen, setReimportOpen] = useState(false);
  const queryClient = useQueryClient();
  function finishForm() {
    if (session.getSnapshot().forms[formSlot.id]) session.removeForm(formSlot.id);
    setFormSlot({ id: crypto.randomUUID() });
    setHistorySaveError(false);
    updateFormDirty(false);
    if (workspace && pendingHistory.current) {
      const url = new URL(window.location.href);
      if (url.pathname === `/admin/trips/${document.id}`) {
        const saved = workspacePreferences(workspaceKey);
        const nextSection = url.searchParams.get("section");
        setSection(isWorkspaceSection(nextSection) ? nextSection : isWorkspaceSection(saved.section ?? null) ? saved.section as WorkspaceSection : "calendar");
        setSelected(workspaceDay(session.draft, url.searchParams.get("day"), saved.day));
        workspaceUrl.current = url.href;
        setNavigationNotice("");
      }
      pendingHistory.current = false;
    }
  }
  const estimate = useMemo(() => { try { return { value: calculateTrip(trip), error: null }; } catch (e) { return { value: null, error: e instanceof Error ? e.message : "Проверьте условия расчёта" }; } }, [trip]);
  const parity = useMemo(() => { try { return JSON.stringify(canonical(calculateTrip(tripInput(state.document)))) === JSON.stringify(canonical(state.document.calculation)); } catch { return false; } }, [state.document]);
  const datesChanged = trip.start_date !== state.document.start_date || trip.end_date !== state.document.end_date;
  useEffect(() => {
    const unload = (event: BeforeUnloadEvent) => {
      const current = session.getSnapshot();
      if (formDirty || mapDirty || workInvalid || (current.localStatus !== "saved" && current.dirty)) {
        event.preventDefault(); event.returnValue = "";
      }
    };
    const navigation = (event: MouseEvent) => {
      const target = (event.target as Element).closest<HTMLElement>("a[href], [data-leave-editor]");
      if (!target || (target as HTMLAnchorElement).target === "_blank" || event.ctrlKey || event.metaKey || event.shiftKey || event.button !== 0) return;
      if (!mapDirty && !formDirty && !workInvalid) return;
      event.preventDefault(); event.stopPropagation();
      setNavigationNotice(workInvalid ? "Заполните обязательные поля или удалите запись перед переходом." : mapDirty ? "Сначала сохраните или отмените выбор остановок карты." : "Сначала примените или отмените изменения в открытой форме.");
    };
    window.addEventListener("beforeunload", unload);
    window.document.addEventListener("click", navigation, true);
    return () => {
      window.removeEventListener("beforeunload", unload);
      window.document.removeEventListener("click", navigation, true);
    };
  }, [session, formDirty, mapDirty, workInvalid]);
  useEffect(() => {
    const back = async () => {
      const sequence = ++historyChange.current;
      const url = new URL(window.location.href);
      const path = `/admin/trips/${document.id}`;
      if (workspace && workInvalid) {
        window.history.replaceState(window.history.state, "", workspaceUrl.current);
        setNavigationNotice("Заполните обязательные поля или удалите запись перед переходом.");
        return;
      }
      if (url.pathname !== path && url.pathname !== path + "/builder") return;
      if (workspace) {
        if (mapDirty) {
          setNavigationNotice("Сначала сохраните или отмените выбор остановок карты.");
          return;
        }
        if (formDirty || dialog || itemPanelOpen || airportPanelOpen || inlineEditing || quickCost) {
          if (formDirty) {
            try {
              if (!session.getSnapshot().forms[formSlot.id]) throw new Error("Form checkpoint is not available.");
              do {
                await session.retryLocal();
                if (sequence !== historyChange.current) return;
              } while (session.getSnapshot().localStatus === "writing");
              if (session.getSnapshot().localStatus === "error") throw new Error("Form checkpoint failed.");
            } catch {
              pendingHistory.current = true;
              setHistorySaveError(true);
              setNavigationNotice("Не удалось сохранить форму на устройстве. Повторите запись перед переходом.");
              return;
            }
            if (sequence !== historyChange.current) return;
          }
          setDialog(null); setEditing(null); setEditingType(null); setItemPanelOpen(false);
          setInlineEditing(null); setQuickCost(null); setAirportEditing(null); setAirportPanelOpen(false);
          setFormSlot({ id: crypto.randomUUID() }); updateFormDirty(false);
          pendingHistory.current = false;
          setHistorySaveError(false);
          setNavigationNotice(formDirty ? "Незавершённая форма сохранена на устройстве. Её можно восстановить ниже." : "");
        }
        workspaceUrl.current = url.href;
        const saved = workspacePreferences(workspaceKey);
        const nextSection = url.searchParams.get("section");
        setSection(isWorkspaceSection(nextSection) ? nextSection : isWorkspaceSection(saved.section ?? null) ? saved.section as WorkspaceSection : "calendar");
        const nextDay = url.searchParams.get("day");
        setSelected(workspaceDay(session.draft, nextDay, saved.day));
        return;
      }
      setMode(url.pathname === path ? "editor" : "builder");
      setStep(Number(url.searchParams.get("step")) || 2);
      setSelected(url.searchParams.get("day") ?? session.draft.days[0]?.id ?? null);
    };
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, [document.id, session, workspace, workspaceKey, mapDirty, workInvalid, formDirty, formSlot.id, dialog, itemPanelOpen, airportPanelOpen, inlineEditing, quickCost, updateFormDirty]);
  const change = (patch: Partial<TripInput>) => session.change({ ...session.draft, ...patch },
    Object.keys(patch).length === 1 && "pricing_percent" in patch ? "pricing_percent" : undefined);
  const days = trip.days.filter(d => d.date >= trip.start_date && d.date <= trip.end_date).sort((a, b) => a.date.localeCompare(b.date));
  const day = days.find(d => d.id === selected) ?? (selected || mode === "builder" ? days[0] : undefined);
  const dayId = day?.id ?? null;
  const calendarEntries = buildCalendarEntries(days, trip.items, days.map(value => value.date));
  const placedItemIds = new Set([...calendarEntries.events, ...calendarEntries.hotelBars].map(entry => entry.itemId));
  const unscheduled = trip.items.filter(item => item.day_id === null || !placedItemIds.has(item.id));
  const isExpense = (item: ItemInput) => item.type === "insurance" || (item.type === "other" && (!item.day_id || !!item.subtype));
  const expenses = trip.items.filter(isExpense);
  const eventsWithoutSchedule = unscheduled.filter(item => !isExpense(item));
  const calculation: Calculation | null = state.dirty ? estimate.value : state.document.calculation;
  const error = state.error;
  const dateRemoval = error instanceof ApiError && error.code === "DATE_REMOVAL_REQUIRED" && dismissedDateError !== error;
  const dateRemovalDetails = error instanceof ApiError ? error.details : null;
  const removedDates = dateRemovalDetails && typeof dateRemovalDetails === "object" && "dates" in dateRemovalDetails && Array.isArray(dateRemovalDetails.dates)
    ? dateRemovalDetails.dates.filter((date): date is string => typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date)) : [];
  function restoreDates() {
    setDismissedDateError(error);
    const { start_date, end_date } = state.document;
    if (!workspace) { change({ start_date, end_date }); return; }
    const base = tripInput(state.document);
    const impact = rangeImpact.current ?? programRangeImpact(base, trip.start_date, trip.end_date);
    const currentDays = new Set(trip.days.map(value => value.id));
    const currentItems = new Set(trip.items.map(value => value.id));
    rangeImpact.current = null;
    change({
      start_date, end_date,
      days: [...trip.days, ...impact.removedDays.filter(value => !currentDays.has(value.id))],
      items: [...trip.items, ...impact.removedItems.filter(value => !currentItems.has(value.id))],
    });
  }
  async function save(confirm = false) { try { await session.save(confirm); } catch { /* Error is presented alongside the retained draft. */ } }
  async function leave(path: string) {
    if (workInvalid) { setNavigationNotice("Заполните обязательные поля или удалите запись перед переходом."); return; }
    if (mapDirty) { setNavigationNotice("Сначала сохраните или отмените выбор остановок карты."); return; }
    if (formDirty || dialog || itemPanelOpen || airportPanelOpen || inlineEditing) { setNavigationNotice("Сначала сохраните или отмените открытую форму."); return; }
    if (!path.endsWith("/preview")) {
      // Both routes use this same Editor. Changing the view needs no RSC request or PUT.
      const url = new URL(path, window.location.origin);
      window.history.pushState(null, "", url);
      setMode(url.pathname === `/admin/trips/${document.id}/builder` ? "builder" : "editor");
      setStep(Number(url.searchParams.get("step")) || 2);
      if (url.searchParams.has("day")) setSelected(url.searchParams.get("day"));
      return;
    }
    setPreviewBusy(true);
    try { await session.save(); if (!formDirtyRef.current) router.push(path); else setNavigationNotice("Сначала примените или отмените изменения в открытой форме."); } catch { /* Stay with the retained draft and error. */ } finally { setPreviewBusy(false); }
  }
  function canOpenForm() {
    if (workInvalid) { setNavigationNotice("Заполните обязательные поля или удалите запись перед переходом."); return false; }
    if (!dialog && !editing && !airportEditing && !inlineEditing && !quickCost && !formDirtyRef.current) return true;
    setNavigationNotice("Сначала сохраните или отмените открытую форму.");
    return false;
  }
  function openDialog(target: NonNullable<typeof dialog>) {
    if (!canOpenForm()) return;
    setNavigationNotice("");
    setDialog(target);
  }
  function editDay(dayId: string) {
    if (workspace) { if (!canOpenForm()) return; setSelected(dayId); navigateWorkspace("day", dayId); return; }
    if (mode === "editor") { void leave(`/admin/trips/${document.id}/builder?step=4&day=${encodeURIComponent(dayId)}`); return; }
    if (!canOpenForm()) return;
    setNavigationNotice(""); setSelected(dayId); setDialog("day");
  }
  function preview() { return leave(`/admin/trips/${document.id}/preview`); }
  function navigateWorkspace(value: WorkspaceSection, nextDay = dayId) {
    if (!canOpenForm() || mapDirty) { if (mapDirty) setNavigationNotice("Сначала сохраните или отмените выбор остановок карты."); return; }
    if (value === "client" && section !== "client") previousClientSection.current = section;
    setNavigationNotice(""); setSection(value);
    if (value === "review" && !validation && !validationBusy) void checkValidation();
    const url = new URL(window.location.href); url.searchParams.set("workspace", "v2"); url.searchParams.set("section", value);
    if (nextDay) url.searchParams.set("day", nextDay); else url.searchParams.delete("day");
    window.history.pushState(null, "", url);
    workspaceUrl.current = url.href;
  }
  useEffect(() => {
    if (!workspace) return;
    try { localStorage.setItem(workspaceKey, JSON.stringify({ section, day: dayId })); } catch { /* Optional display preference. */ }
  }, [workspace, workspaceKey, section, dayId]);
  function changeStep(value: number) { if (dialog || itemPanelOpen || airportPanelOpen) return; if (inlineEditing) { setNavigationNotice("Сначала сохраните или отмените открытую форму."); return; } setStep(value); }
  function selectDay(value: string) { if (dialog || itemPanelOpen || airportPanelOpen) return; if (inlineEditing || formDirty || mapDirty) { setNavigationNotice("Сначала сохраните или отмените открытую форму."); return; } setSelected(value); if (workspace) { const url = new URL(window.location.href); url.searchParams.set("day", value); window.history.pushState(null, "", url); workspaceUrl.current = url.href; } }
  function editDestination(day: string) {
    if (formDirtyRef.current) return;
    finishForm();
    setSelected(day);
    const url = new URL(window.location.href);
    url.searchParams.set("day", day);
    window.history.replaceState(window.history.state, "", url);
    workspaceUrl.current = url.href;
    setDialog("day");
  }
  useEffect(() => {
    if (mode !== "builder") return;
    const url = new URL(window.location.href); url.searchParams.set("step", String(step));
    if (dayId) url.searchParams.set("day", dayId); else url.searchParams.delete("day");
    window.history.replaceState(window.history.state, "", url);
  }, [mode, step, dayId]);
  function nextPosition(targetDayId: string | null) { return Math.max(-1, ...trip.items.filter(item => item.day_id === targetDayId).map(item => item.position)) + 1; }
  function openEditor(item: ItemInput, chooseType = false) {
    if (!canOpenForm()) return;
    setSelectedItemId(item.id); setNavigationNotice(""); setRequireTypeChoice(chooseType); setEditing(item); setEditingType(item.type); setItemPanelOpen(true);
  }
  function openInlineEditor(item: ItemInput) {
    if (inlineEditing?.id === item.id) return;
    if (!canOpenForm()) return;
    setSelectedItemId(item.id); setNavigationNotice(""); setInlineEditing(item);
  }
  function closeInlineEditor() { setInlineEditing(null); finishForm(); }
  function canCloseItemEditor(editor: "inline" | "panel") {
    if (!formDirtyRef.current) return true;
    setDiscardEditor(editor);
    return false;
  }
  function requestDelete(item: ItemInput) {
    if (formDirtyRef.current && inlineEditing && inlineEditing.id !== item.id) {
      setNavigationNotice("Сначала сохраните или отмените открытую форму."); return;
    }
    setDeleting(item);
  }
  function isSavedItem(item: ItemInput) {
    return trip.items.some(saved => saved.id === item.id);
  }
  function submitInline(item: ItemInput, rate?: CurrencyRateInput) {
    if (!inlineEditing) return;
    const moved = item.day_id !== inlineEditing.day_id ? { ...item, position: nextPosition(item.day_id) } : item;
    change({ items: trip.items.some(existing => existing.id === moved.id) ? trip.items.map(existing => existing.id === moved.id ? moved : existing) : [...trip.items, moved], rates: rate ? [...trip.rates.filter(existing => existing.currency !== rate.currency), rate] : trip.rates });
    closeInlineEditor();
  }
  function closeEditor() { finishForm(); setItemPanelOpen(false); }
  function add(type: ItemType) {
    const subtype = ({ transfer: "bus", meal: "restaurant", activity: "activity" } as Partial<Record<ItemType, ItemSubtype>>)[type] ?? null;
    const item = { ...newCategoryItem(type, subtype, day ?? null, trip.base_currency, trip.start_date), position: nextPosition(dayId) };
    if (mode === "builder" && ((step === 2 && type === "flight") || (step === 3 && type === "hotel"))) { openInlineEditor(item); return; }
    openEditor(item);
  }
  function addExpense(subtype: ItemSubtype) {
    if (mode === "editor") setSelected(null);
    openEditor({ ...newCategoryItem("other", subtype, null, trip.base_currency, trip.start_date), position: nextPosition(null) });
  }
  function createRange(targetDayId: string, start: string, end: string) {
    const targetDay = days.find(value => value.id === targetDayId);
    if (!targetDay || !canOpenForm()) return;
    if (dayId !== targetDayId) selectDay(targetDayId);
    openEditor({ ...newItem("other", targetDay, trip.base_currency, trip.start_date), position: nextPosition(targetDayId), start_time: start, end_time: end }, true);
  }
  function createFreeTime(start: string, end: string) {
    if (!day || !canOpenForm()) return;
    openEditor({
      ...newItem("other", day, trip.base_currency, trip.start_date),
      title: "Свободное время", unit_price: "0", position: nextPosition(day.id),
      start_time: start, end_time: end,
    });
  }
  function reorderDay(orderedIds: string[]) {
    if (!canOpenForm()) return;
    const positions = new Map(orderedIds.map((id, index) => [id, index]));
    change({ items: trip.items.map(item => positions.has(item.id) ? { ...item, position: positions.get(item.id)! } : item) });
  }
  function moveItem(itemId: string, targetDayId: string, start: string, end: string, endDayId: string | null) {
    const item = trip.items.find(value => value.id === itemId);
    if (!item || !days.some(value => value.id === targetDayId) || (endDayId && !days.some(value => value.id === endDayId))) return;
    const position = item.day_id === targetDayId ? item.position : nextPosition(targetDayId);
    if (item.day_id === targetDayId && item.end_day_id === endDayId && item.start_time === start && item.end_time === end) return;
    change({ items: trip.items.map(value => value.id === itemId ? { ...value, day_id: targetDayId, end_day_id: endDayId, start_time: start, end_time: end, position } : value) });
    if (dayId !== targetDayId) selectDay(targetDayId);
  }
  function moveHotel(itemId: string, checkIn: string, checkOut: string, targetDayId: string) {
    const item = trip.items.find(value => value.id === itemId);
    if (!item || item.type !== "hotel" || !days.some(value => value.id === targetDayId && value.date === checkIn)) return;
    const position = item.day_id === targetDayId ? item.position : nextPosition(targetDayId);
    if (item.check_in === checkIn && item.check_out === checkOut && item.day_id === targetDayId) return;
    change({ items: trip.items.map(value => value.id === itemId ? { ...value, day_id: targetDayId, check_in: checkIn, check_out: checkOut, position } : value) });
    if (dayId !== targetDayId) selectDay(targetDayId);
  }
  function openItem(itemId: string) {
    const item = trip.items.find(candidate => candidate.id === itemId);
    if (!item) return;
    if (mode === "builder" && ((step === 2 && item.type === "flight") || (step === 3 && item.type === "hotel"))) { openInlineEditor(item); return; }
    openEditor(item);
  }
  const validationStale = !!validation && (!online || validationNeedsRefresh || state.dirty || formDirty || state.status === "saving" || validation.version !== state.document.version);
  function withHistoryError(form: ReactNode) {
    return <>{historySaveError && <p role="alert" className="finance-warning">Не удалось сохранить форму на устройстве. Повторите запись перед переходом.</p>}{form}</>;
  }
  function inIssueContext(surface: ActiveIssue["surface"], form: ReactNode) {
    const content = withHistoryError(form);
    return activeIssue?.surface === surface
      ? <ValidationIssueContext issue={activeIssue.issue} location={activeIssue.location} stale={validationStale}>{content}</ValidationIssueContext>
      : content;
  }
  function closeDetailsDialog() { finishForm(); setDialog(null); setActiveIssue(null); }
  async function checkValidation({ mutate, appliedVersion }: { mutate?: () => Promise<unknown>; appliedVersion?: number } = {}) {
    if (validationRequest.current && appliedVersion === undefined) return;
    const request = Symbol();
    validationRequest.current = request;
    setValidationBusy(true); setValidationError("");
    try {
      if (mutate) await mutate();
      if (validationRequest.current !== request) return;
      if (mutate) setValidationNeedsRefresh(true);
      try {
        const result = await tripApi.validate(document.id);
        const current = session.getSnapshot();
        if (validationRequest.current !== request || current.dirty || current.status === "saving") return;
        if (current.document.version !== result.version || (appliedVersion !== undefined && result.version !== appliedVersion)) {
          setValidationNeedsRefresh(true);
          setValidationError("Результат устарел: версия поездки на сервере изменилась. Обновите поездку и повторите проверку.");
          return;
        }
        setValidation(result); setValidationNeedsRefresh(false); setValidationSelection([]); setPrompt(""); setPromptNotice("");
      } catch {
        if (validationRequest.current === request) setValidationError("Не удалось проверить маршрут. Повторите попытку.");
      }
    } finally {
      if (validationRequest.current === request) {
        validationRequest.current = null;
        setValidationBusy(false);
      }
    }
  }
  useEffect(() => {
    if (!online) { lastAutoValidation.current = null; return; }
    if (!(validationOpen || (workspace && section === "review")) || state.dirty || state.status !== "saved" || formDirty) return;
    if (lastAutoValidation.current === state.document.version) return;
    lastAutoValidation.current = state.document.version;
    void checkValidation({ appliedVersion: state.document.version });
    // Recheck only after a confirmed revision, not after validation state changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [validationOpen, workspace, section, online, state.dirty, state.status, state.document.version, formDirty]);
  function navigateIssue(issue: ValidationIssue) {
    if (!canOpenForm()) return;
    const snapshot = session.getSnapshot();
    if (validationNeedsRefresh) {
      setValidationError("Результат устарел. Проверьте маршрут снова."); return;
    }
    if (!validation || snapshot.dirty || snapshot.status === "saving" || validation.version !== snapshot.document.version) {
      setValidationError("Результат устарел. Сохраните изменения и проверьте маршрут снова."); return;
    }
    setValidationError("");
    setNavigationNotice("");
    const [, root, scope, index, ...fields] = issue.path.split("/");
    const saved = snapshot.document;
    const item = issue.item_id ? saved.items.find(value => value.id === issue.item_id) : scope === "items" ? saved.items[pointerIndex(index)] : undefined;
    const targetDay = item?.day_id ?? issue.day_id ?? (scope === "days" ? saved.days[pointerIndex(index)]?.id : undefined);
    const targetDayExists = targetDay && days.some(value => value.id === targetDay);
    if (targetDayExists) {
      setSelected(targetDay);
      if (mode === "builder") setStep(4);
    }
    if (item) {
      setActiveIssue({ issue, surface: "item", location: itemIssueLocation(issue, item, scope === "items" ? fields : []) });
      openEditor(item);
    } else if (scope !== "items" && !issue.item_id && targetDayExists) {
      setActiveIssue({ issue, surface: "day", location: { field: scope === "days" ? fields[0] : undefined } });
      setDialog("day");
    } else if (root === "trip" && !issue.item_id && !issue.day_id && !["items", "days"].includes(scope)) {
      setActiveIssue({ issue, surface: "settings", location: { field: scope } });
      setDialog("settings");
    } else setValidationError("Указанные данные маршрута недоступны. Проверьте маршрут снова.");
  }
  function openReimport() {
    if (session.getSnapshot().dirty || session.getSnapshot().status === "saving" || formDirtyRef.current || dialog || itemPanelOpen || airportPanelOpen || inlineEditing) {
      setValidationError("Сначала сохраните изменения и закройте открытые формы.");
      return;
    }
    setValidationError(""); setReimportOpen(true);
  }
  function reimportApplied(updated: TripDocument) {
    session.acceptExternal(updated);
    queryClient.setQueryData(["trip", document.id], updated);
    setValidation(null); setValidationSelection([]); setPrompt("");
    lastAutoValidation.current = updated.version;
    void checkValidation({ appliedVersion: updated.version });
  }
  async function exportValidationTrip() {
    if (formDirtyRef.current || dialog || itemPanelOpen || airportPanelOpen || inlineEditing) { setValidationError("Сначала примените или отмените открытую форму."); return; }
    setValidationBusy(true); setValidationError("");
    try {
      const saved = await session.save();
      if (formDirtyRef.current || session.getSnapshot().dirty) { setValidationError("Сначала сохраните изменения в поездке."); return; }
      const snapshot = await tripApi.exportSnapshot(document.id, saved.version, userId);
      if (snapshot.version !== saved.version || session.getSnapshot().dirty || session.getSnapshot().document.version !== saved.version || formDirtyRef.current) { setValidationError("Версия маршрута изменилась. Сохраните изменения и повторите скачивание."); return; }
      const blob = await serializeTripExport(saved);
      const contents = JSON.parse(await blob.text()) as Record<string, unknown>;
      contents.reimport = { trip_id: saved.id, snapshot_id: snapshot.snapshot_id };
      const exportBlob = new Blob([JSON.stringify(contents, null, 2)], { type: "application/json;charset=utf-8" });
      if (exportBlob.size > 10 * 1024 * 1024) { setValidationError("Экспорт превышает 10 МБ. Уменьшите фотографии и повторите попытку."); return; }
      if (session.getSnapshot().dirty || session.getSnapshot().document.version !== saved.version || formDirtyRef.current) { setValidationError("Версия маршрута изменилась. Сохраните изменения и повторите скачивание."); return; }
      const url = URL.createObjectURL(exportBlob), link = window.document.createElement("a");
      link.href = url; link.download = `travel-club-${document.id}.json`; link.click(); URL.revokeObjectURL(url);
    } catch { setValidationError("Не удалось сохранить или скачать маршрут. Повторите попытку."); }
    finally { setValidationBusy(false); }
  }
  async function copyPrompt() {
    try { await navigator.clipboard.writeText(prompt); setPromptNotice("Промпт скопирован."); }
    catch { setPromptNotice("Не удалось скопировать. Выделите и скопируйте текст вручную."); }
  }
  function applyTransfer(item: ItemInput) {
    const current = session.draft;
    change({ items: current.items.some(value => value.id === item.id) ? current.items.map(value => value.id === item.id ? item : value) : [...current.items, item] });
    setSelected(item.day_id);
  }
  function openAirport(itemId: string, kind: AirportKind) {
    if (!canOpenForm()) return;
    setNavigationNotice(""); setAirportEditing({ itemId, kind }); setAirportPanelOpen(true);
  }
  function recoverForm(id: string, form: FormDraft) {
    if (!canOpenForm()) return;
    if ((form.kind === "day" && !days.some(day => day.id === form.values.id)) ||
        (form.kind === "airport" && !trip.items.some(item => item.id === form.itemId && item.type === "flight"))) {
      setNavigationNotice("В этой версии нет нужного дня или рейса. Верните его через историю версий и восстановите форму.");
      return;
    }
    setFormSlot({ id, recovered: form });
    if (form.kind === "item") openEditor(trip.items.find(item => item.id === form.item.id) ?? form.item, !form.typeChosen);
    else if (form.kind === "airport") openAirport(form.itemId, form.boundary);
    else {
      if (form.kind === "day") setSelected(form.values.id);
      openDialog(form.kind);
    }
  }
  const airportFlight = airportEditing && trip.items.find(item => item.id === airportEditing.itemId && item.type === "flight");
  const saveLabel = formDirty ? "Есть незавершённые изменения в форме" : { saved: "Сохранено", dirty: "Есть изменения", saving: "Сохранение…", error: "Не удалось сохранить", conflict: "Конфликт версий" }[state.status];
  const renderCalendar = (visibleDayId?: string) => <TripCalendar
          visibleDayId={visibleDayId}
          preferenceKey={!visibleDayId && workspace ? `travel-club:calendar-scale:${userId}:${document.id}` : undefined}
          title={visibleDayId ? "Календарь выбранного дня" : undefined}
          accessibleLabel={visibleDayId ? "Календарь выбранного дня" : undefined}
          selectedItemId={selectedItemId}
          onSelectItem={setSelectedItemId}
          days={days}
          items={trip.items}
          calculation={calculation}
          baseCurrency={trip.base_currency}
          selectedDayId={dayId}
          onSelectDate={selectDay}
          onEditDay={editDay}
          onOpenItem={openItem}
          onOpenAirport={openAirport}
          onCreateRange={createRange}
          onMoveItem={moveItem}
          onMoveHotel={moveHotel}
        />;
  const expensePanel = <section className="unscheduled-section" aria-label="Дополнительные расходы">
          <div className="unscheduled-heading"><div><h2>Дополнительные расходы</h2><p>Выберите расход на всю поездку. По умолчанию цена считается за каждого участника.</p></div></div>
          <div className="item-type-buttons expense-buttons">{extraExpenses.map(({ subtype, label }) => <button key={subtype} onClick={() => addExpense(subtype)}><Plus size={15} aria-hidden />{label}</button>)}</div>
          {expenses.length > 0 && <div className="unscheduled-list">{expenses.map(item => { const cost = calculation?.items.find(value => value.id === item.id); return <button key={item.id} className="unscheduled-item" onClick={() => openEditor(item)}><span><small>{itemDisplayLabel(item)} · Вся поездка</small><strong>{item.title}</strong></span><b>{cost ? formatMoney(cost.normalized_amount, trip.base_currency) : "—"}</b><ChevronRight size={18} aria-hidden /></button>; })}</div>}
        </section>;
  const unscheduledPanel = <section className="unscheduled-section" aria-labelledby="unscheduled-title">
          <div className="unscheduled-heading"><div><h2 id="unscheduled-title">Без времени</h2><p>Пункты маршрута без времени остаются доступными здесь.</p></div></div>
          {eventsWithoutSchedule.length ? <div className="unscheduled-list">{eventsWithoutSchedule.map(item => { const cost = calculation?.items.find(value => value.id === item.id); const itemDay = days.find(value => value.id === item.day_id); return <button key={item.id} className="unscheduled-item" onClick={() => openEditor(item)}><span><small>{item.day_id ? itemDay ? formatDate(itemDay.date, true) : "День вне диапазона" : "Вся поездка"} · {itemDisplayLabel(item)}</small><strong>{item.title}</strong></span><b>{cost ? formatMoney(cost.normalized_amount, trip.base_currency) : "—"}</b><ChevronRight size={18} aria-hidden /></button>; })}</div> : <p className="unscheduled-empty">Пока нет пунктов маршрута без времени.</p>}
        </section>;
  const financePanel = <Finances trip={trip} calculation={calculation} error={state.dirty ? estimate.error : null} onChange={change} onRates={() => openDialog("rates")} onOpenItem={openItem} />;
  const editingSavedItem = editing && trip.items.some(item => item.id === editing.id);
  const editingFlight = editingType === "flight";
  const formActive = !!(dialog || itemPanelOpen || inlineEditing || airportPanelOpen || quickCost);
  return <FormDraftContext.Provider value={formActive ? { draft: trip, recovered: formSlot.recovered, write: remember } : null}>
    {workspace ? <header data-trip-workspace={section} className={styles.top}><Link href="/admin/trips" className={styles.back}><ArrowLeft size={18} aria-hidden />Поездки</Link><div className={styles.title}><button type="button" onClick={() => openDialog("settings")}>{trip.internal_title}</button><span title={direction || undefined}>{direction && `${direction} · `}{formatDate(trip.start_date)} — {formatDate(trip.end_date)} · {trip.participants} участников</span></div><div className={styles.actions}><span role="status">{saveLabel}</span><button type="button" onClick={openReimport} disabled={formActive || state.dirty || state.status === "saving"}><FileJson size={17} aria-hidden />Импорт</button><button type="button" onClick={() => void exportValidationTrip()} disabled={validationBusy || formActive}><FileJson size={17} aria-hidden />Экспорт</button><button type="button" onClick={() => openDialog("settings")}><Settings2 size={17} aria-hidden />Настройки</button></div></header> : <><Link href="/admin/trips" className="back-link"><ArrowLeft size={17} aria-hidden />Все поездки</Link><div className="editor-heading"><div className="min-w-0"><span className={`status-badge status-${trip.status}`}>{statusLabels[trip.status]}</span><h1>{trip.internal_title}</h1><p>{direction && `${direction} · `}{formatDate(trip.start_date)} — {formatDate(trip.end_date)} · {days.length} дней · {trip.participants} участников</p><p className="editor-quick-total">Себестоимость <strong>{calculation ? formatMoney(calculation.cost_total, trip.base_currency) : "—"}</strong></p></div><div className="editor-actions"><button className="secondary-button" onClick={() => openDialog("settings")}><Settings2 size={17} aria-hidden />Параметры</button><button className="secondary-button" onClick={() => { void preview(); }} disabled={previewBusy || formDirty}><Eye size={17} aria-hidden />Клиентский вид</button><button className="primary-button" onClick={() => { void save(); }} disabled={state.status === "saving" || state.status === "conflict" || formDirty}><Save size={17} aria-hidden />Сохранить</button><button className="secondary-button" disabled={previewBusy || formDirty} onClick={() => { void leave(mode === "builder" ? `/admin/trips/${document.id}` : `/admin/trips/${document.id}/builder?step=4`); }}>{mode === "builder" ? "Полный редактор" : "Пошаговый конструктор"}</button><p role="status" className={`save-status ${state.status === "error" ? "text-danger" : ""}`}>{saveLabel}</p></div></div></>}
    {workspace && section !== "client" && <nav className={styles.nav} aria-label="Разделы поездки">{workspaceSections.map(([id, label, Icon]) => <button key={id} type="button" aria-pressed={section === id} onClick={() => navigateWorkspace(id)}><Icon size={18} aria-hidden />{label}</button>)}</nav>}
    <DraftControls session={session} state={state} active={formSlot.id} blocked={formActive || mapDirty || workInvalid}
      recover={recoverForm} apply={reimportApplied}>
      {workspace && <button className="secondary-button" type="button" disabled={formActive} onClick={() => openDialog("dates")}>Даты поездки</button>}
      <button className="secondary-button" type="button" aria-expanded={validationOpen} onClick={() => setValidationOpen(!validationOpen)}>Проверка маршрута{validationStale ? " · устарела" : validation ? ` · ${validation.issues.filter(issue => !issue.ignored).length}` : ""}</button>
    </DraftControls>
    {state.document.unapplied_import_id && <p className="finance-warning" role="status">Часть исходных данных не применена. Смета неполная, публикация недоступна. <ImportSourceLink draftId={state.document.unapplied_import_id} /></p>}
    {navigationNotice && <p role="status" className="finance-warning">{navigationNotice}</p>}
    {workspace && section !== "review" && validationError && <p role="alert" className="finance-warning">{validationError}</p>}
    {(validationOpen || (workspace && section === "review")) && <div className="my-4">
      {workspace && section === "review" && !validation && !validationBusy && <button className="secondary-button" type="button" onClick={() => void checkValidation()}>Проверить маршрут</button>}
      {validationBusy && <p role="status">Проверяем сохранённый маршрут…</p>}
      {validationError && <p role="alert" className="finance-warning">{validationError}</p>}
      {validationStale && <p role="status" className="finance-warning">{validationNeedsRefresh ? "Результат устарел. Проверьте маршрут снова." : "Результат устарел: проверяется только сохранённая версия. Сохраните изменения и проверьте маршрут снова."}</p>}
      {!online && <p role="status">Нет сети. Маршрут не проверен сервером целиком.</p>}
      {(state.dirty || !online) && reviewTrip(trip).filter(issue => issue.code === "time_conflict").map(issue => <div key={`${issue.dayId}:${issue.itemIds.join(":")}`} role="status" className="finance-warning"><p>Локальная проверка: {issue.message}</p>{issue.itemIds.map(id => <button key={id} type="button" className="text-link" onClick={() => openItem(id)}>Открыть {trip.items.find(item => item.id === id)?.title || "событие"}</button>)}</div>)}
      {(state.dirty || !online) && trip.items.some(item => item.price_pending) && <div role="status" className="finance-warning"><strong>В текущем черновике стоимость ещё уточняется:</strong><ul>{trip.items.filter(item => item.price_pending).map(item => <li key={item.id}><button type="button" className="text-link" onClick={() => openItem(item.id)}>{item.title || "Событие"}</button></li>)}</ul></div>}
      {validation && <TripValidationPanel reviewLayout={workspace} issues={(state.dirty || !online) ? validation.issues.filter(issue => issue.code !== "price_pending" || !trip.items.some(item => item.id === issue.item_id && item.price_pending)) : validation.issues} fixedIssues={validation.fixed_issues} checkedAt={validation.checked_at} checkedVersion={validation.version} selectedIds={validationSelection} stale={validationStale} importDraftId={state.document.unapplied_import_id}
        onSelect={validationBusy ? undefined : setValidationSelection} onNavigate={validationBusy ? undefined : navigateIssue}
        onRevalidate={validationBusy ? undefined : () => { void checkValidation(); }}
        onGeneratePrompt={validationStale || validationBusy ? undefined : ids => { setPrompt(validationPrompt(state.document, validation.issues, ids)); setPromptNotice(""); }}
        onExport={validationBusy ? undefined : () => { void exportValidationTrip(); }} onImport={validationBusy ? undefined : openReimport}
        onIgnore={validationBusy ? undefined : (issue, reason) => checkValidation({ mutate: () => tripApi.ignoreValidationIssue(document.id, issue.id, state.document.version, reason) })}
        onRestore={validationBusy ? undefined : issue => checkValidation({ mutate: () => tripApi.restoreValidationIssue(document.id, issue.id, state.document.version) })}
        onDefer={validationBusy ? undefined : issue => checkValidation({ mutate: () => tripApi.deferValidationIssue(document.id, issue.id, state.document.version) })}
        onRestoreDeferred={validationBusy ? undefined : issue => checkValidation({ mutate: () => tripApi.restoreDeferredIssue(document.id, issue.id, state.document.version) })} />}
      {prompt && <div className="my-4"><label htmlFor="validation-prompt">Промпт для исправления</label><textarea id="validation-prompt" className="w-full" rows={10} readOnly value={prompt} /><button type="button" className="secondary-button" disabled={validationStale || validationBusy} onClick={() => { void copyPrompt(); }}>Скопировать промпт</button>{promptNotice && <p role="status">{promptNotice}</p>}</div>}
    </div>}
    {reimportOpen && <Modal title="Обновление маршрута" onClose={() => setReimportOpen(false)}><TripReimport key={document.id} tripId={document.id} currentVersion={state.document.version} onApplied={reimportApplied} /></Modal>}
    {trip.items.some(item => item.price_pending) && <p className="finance-warning" role="status">Смета неполная: стоимость некоторых переездов не указана. Добавьте цены в финансовой сводке.</p>}
    {error && state.status !== "conflict" && <ErrorNotice error={error} retry={error instanceof ApiError && [401, 403, 404].includes(error.status) ? undefined : () => { void save(); }} />}
    {error instanceof ApiError && error.status === 401 && <Link href={`/admin/login?next=/admin/trips/${document.id}`} className="secondary-button">Войти заново</Link>}
    {!parity && <div className="error-notice" role="alert">Предварительный расчёт отличается от сервера. {state.dirty ? `До сохранения показан предварительный расчёт; подтверждённая версия ${document.version}: ${formatMoney(document.calculation.cost_total, document.base_currency)}.` : `Показана серверная смета версии ${document.version}.`} Проверьте условия расчёта.</div>}
    {!parity && state.dirty && <ConfirmedBudget document={document} />}
    {datesChanged && error instanceof ApiError && error.status === 422 && <div className="mt-3 mb-6" role="status"><p className="text-muted mb-3">Новые даты ещё не сохранены. Исправьте условия элементов или верните диапазон {formatDate(state.document.start_date)} — {formatDate(state.document.end_date)}. Остальные изменения останутся в черновике.</p><button className="secondary-button" onClick={restoreDates}>Вернуть прежние даты</button></div>}
    {!workspace && <TravelMaps id={document.id} dirty={state.dirty || formDirty || state.status === "saving"} version={state.document.version} onDirtyChange={setMapDirty} />}
    {workspace ? <div className={styles.content}>
      <div className={styles.calendarWorkspace} hidden={section !== "calendar"}>{renderCalendar()}{section === "calendar" && unscheduledPanel}</div>
      {section === "day" && <nav className={styles.days} aria-label="Дни поездки">{days.map(value => <button key={value.id} type="button" aria-pressed={dayId === value.id} onClick={() => selectDay(value.id)}>{formatDate(value.date, true)}</button>)}</nav>}
      {section === "day" && <>{dayId && <DayView trip={trip} dayId={dayId} selectedItemId={selectedItemId} calculation={calculation}
        onOpen={openItem} onDetails={() => openDialog("day")} onFreeTime={createFreeTime} onReorder={reorderDay} />}
        <section className="add-item-section" aria-label="Добавить в маршрут"><h2>Добавить в маршрут</h2><div className="item-type-buttons">{eventCategories.map(({ type, label }) => <button key={type} onClick={() => add(type)}><Plus size={15} aria-hidden />{label}</button>)}</div></section></>}
      {section === "map" && dayId && <MapView trip={trip} dayId={dayId} onDayChange={selectDay} onChange={change} onAddTransfer={applyTransfer} onOpenItem={openItem} selectedItemId={selectedItemId} onSelectItem={setSelectedItemId} />}
      {section === "notes" && <WorkView trip={trip} onChange={next => session.change(next)} onInvalidChange={setWorkInvalid} onTrip={() => openDialog("settings")}
        onDay={id => { if (!days.some(day => day.id === id) || !canOpenForm()) return; setSelected(id); navigateWorkspace("day", id); }}
        onItem={id => { const item = trip.items.find(value => value.id === id); if (!item || !canOpenForm()) return; const targetDay = item.day_id && days.some(day => day.id === item.day_id) ? item.day_id : dayId; if (targetDay) setSelected(targetDay); navigateWorkspace("day", targetDay); openItem(id); }} />}
      {section === "client" && <><ClientView trip={trip} tripId={document.id} onChange={next => session.change(next)} onBack={() => navigateWorkspace(previousClientSection.current)} onSave={() => void save()} saveLabel={saveLabel} version={state.document.version} dirty={state.dirty} saving={state.status === "saving"} onInvalidChange={setWorkInvalid} onPhotoBusy={(key, busy) => setPhotoBusy(previous => { const next = new Set(previous); if (busy) next.add(key); else next.delete(key); return next; })} onPhotoChange={(key, value) => { const current = session.draft; session.change(key === "cover" ? { ...current, cover_photo_id: value } : { ...current, days: current.days.map(day => day.id === key ? { ...day, photo_id: value } : day) }); }} />
        <TripPreview id={document.id} embedded revision={state.document.version} blocked={state.dirty || state.status !== "saved" || state.localStatus !== "saved" || photoBusy.size > 0 || formDirty || workInvalid} /></>}
      {section === "budget" && <><Budget trip={trip} calculation={calculation} version={document.version} provisional={state.dirty || state.status === "saving"} onChange={change} onRates={() => openDialog("rates")} onOpenItem={openItem} onEditCost={item => { if (canOpenForm()) setQuickCost(item); }} />{estimate.error && state.dirty && <p role="alert" className="finance-warning">{estimate.error}</p>}{expensePanel}</>}
    </div> : mode === "builder" ? <TripBuilder trip={trip} days={days} dayId={dayId} step={step} selectedItemId={selectedItemId} activeItem={inlineEditing} calculation={calculation}
      renderItemForm={itemId => inlineEditing?.id === itemId ? <ItemForm key={inlineEditing.id} context={step === 2 ? "long-haul" : "default"} initial={inlineEditing} trip={trip} flightHistory={flightHistory} playgroundCompact
        onDirtyChange={updateFormDirty} onDelete={isSavedItem(inlineEditing) ? () => requestDelete(inlineEditing) : undefined}
        onCancel={() => { if (canCloseItemEditor("inline")) closeInlineEditor(); }} onSubmit={submitInline} /> : null}
      calendar={renderCalendar} map={dayId && <DayRouteMap trip={trip} dayId={dayId} onChange={change} onAddTransfer={applyTransfer} onOpenItem={openItem} hideBoundaries selectedItemId={selectedItemId} onSelectItem={setSelectedItemId} />}
      finances={financePanel} expenses={expensePanel} busy={previewBusy || formDirty} onStep={changeStep} onDay={selectDay} onSelectItem={setSelectedItemId} onOpenItem={openItem} onDelete={requestDelete} onAdd={add}
      onSettings={() => openDialog("settings")} onDayDetails={() => openDialog("day")} onChange={change} onFinish={() => { void leave(`/admin/trips/${document.id}`); }} /> : <div className="editor-layout">
      <div className="route-workspace">
        {renderCalendar()}
        {dayId&&<DayRouteMap trip={trip} dayId={dayId} onChange={change} onAddTransfer={applyTransfer} onOpenItem={openItem}/>}
        <section className="add-item-section" aria-label="Добавить в маршрут">
          <div><h2>Добавить в маршрут</h2><p>{day ? `Выбран ${formatDate(day.date)}. Выберите тип события.` : "Выберите тип события. Дату можно указать в форме."}</p></div>
          <div className="item-type-buttons">{eventCategories.map(({ type, label }) => <button key={type} onClick={() => add(type)}><Plus size={15} aria-hidden />{label}</button>)}</div>
        </section>
        {expensePanel}
        {unscheduledPanel}
      </div>
      {financePanel}
    </div>}
    {dialog === "settings" && <Modal variant={workspace ? "panel" : "dialog"} title="Параметры поездки" onRequestClose={() => { if (workspace && formDirtyRef.current) { setNavigationNotice("Примените изменения или нажмите «Отмена» в форме."); return false; } return true; }} onClose={closeDetailsDialog}>{inIssueContext("settings", <TripForm initial={trip} showDates={!workspace} action="Применить изменения" onDirtyChange={updateFormDirty} onCancel={closeDetailsDialog} onSubmit={values => { const range = dateList(values.start_date, values.end_date); const added = range.filter(date => !trip.days.some(d => d.date === date)).map(emptyDay); change({ ...values, ...(workspace ? { start_date: trip.start_date, end_date: trip.end_date } : {}), days: workspace ? trip.days : [...trip.days, ...added], rates: values.base_currency !== trip.base_currency ? [] : trip.rates }); closeDetailsDialog(); }} />)}{workspace && <section aria-label="Страны и города"><h3>Страны и города</h3><p>{formDirty ? "Примените изменения в параметрах, чтобы изменить место дня." : "Укажите место для каждого дня поездки."}</p>{days.map(value => <button key={value.id} type="button" className="secondary-button" disabled={formDirty} onClick={() => editDestination(value.id)}>{formatDate(value.date, true)} · {[value.country, value.city].filter(Boolean).join(", ") || "Указать место"}</button>)}</section>}</Modal>}
    {dialog === "dates" && <Modal variant="panel" title="Даты поездки" onClose={closeDetailsDialog} onRequestClose={() => {
      if (!formDirtyRef.current) return true;
      setNavigationNotice("Примените новые даты или нажмите «Отмена» в форме.");
      return false;
    }}><DatePanel draft={trip} onDirtyChange={updateFormDirty} onCancel={closeDetailsDialog} onChange={(next, confirmRemoval) => {
      rangeImpact.current = confirmRemoval ? programRangeImpact(trip, next.start_date, next.end_date) : null;
      session.change(next);
      closeDetailsDialog();
      if (confirmRemoval) void save(true);
    }} /></Modal>}
    {dialog === "day" && day && <Modal variant={workspace ? "panel" : "dialog"} title="Детали дня" onClose={closeDetailsDialog}>{inIssueContext("day", <DayForm day={day} tripId={document.id} onDirtyChange={updateFormDirty} onCancel={closeDetailsDialog} onSave={updated => { change({ days: trip.days.map(d => d.id === updated.id ? updated : d) }); closeDetailsDialog(); }} />)}</Modal>}
    {dialog === "rates" && <Modal title="Валюты и курсы" onClose={closeDetailsDialog}>{withHistoryError(<RatesForm trip={trip} onDirtyChange={updateFormDirty} onCancel={closeDetailsDialog} onSave={rates => { change({ rates }); closeDetailsDialog(); }} />)}</Modal>}
    {quickCost && <Modal variant="panel" title={`Стоимость: ${quickCost.title}`} onRequestClose={() => { if (formDirtyRef.current) { setNavigationNotice("Примените или отмените изменения стоимости."); return false; } return true; }} onClose={() => { finishForm(); setQuickCost(null); }}><QuickCostForm key={quickCost.id} initial={quickCost} trip={trip} onDirtyChange={updateFormDirty} onCancel={() => { finishForm(); setQuickCost(null); }} onSave={(item, rate) => { change({ items: trip.items.map(existing => existing.id === item.id ? item : existing), rates: rate ? [...trip.rates.filter(existing => existing.currency !== rate.currency), rate] : trip.rates }); finishForm(); setQuickCost(null); }} /></Modal>}
    {editing && <Modal variant="panel" open={itemPanelOpen}
      title={editingSavedItem ? editingFlight ? "Редактирование авиаперелёта" : "Редактирование элемента" : editingFlight ? "Новый перелёт" : "Новый элемент"}
      onRequestClose={() => canCloseItemEditor("panel")}
      onClose={() => { if (itemPanelOpen) closeEditor(); setEditing(null); setEditingType(null); setActiveIssue(null); }}>
      {inIssueContext("item", <ItemForm context={mode === "builder" && step === 2 ? "long-haul" : "default"} initial={editing} trip={trip} flightHistory={flightHistory} requireTypeChoice={requireTypeChoice} requireSchedule={workspace} onDirtyChange={updateFormDirty} onTypeChange={setEditingType} useDialogHeading playgroundCompact
        onDelete={editingSavedItem ? () => requestDelete(editing) : undefined}
        onCancel={() => { if (canCloseItemEditor("panel")) closeEditor(); }}
        onSubmit={(item, rate) => {
          const moved = item.day_id !== editing.day_id ? { ...item, position: nextPosition(item.day_id) } : item;
          change({ items: trip.items.some(i => i.id === moved.id) ? trip.items.map(i => i.id === moved.id ? moved : i) : [...trip.items, moved], rates: rate ? [...trip.rates.filter(r => r.currency !== rate.currency), rate] : trip.rates });
          closeEditor();
        }} />)}
    </Modal>}
    {discardEditor && <Confirm title="Закрыть без сохранения?" action="Не сохранять" onClose={() => setDiscardEditor(null)} onConfirm={() => { if (discardEditor === "inline") closeInlineEditor(); else closeEditor(); setDiscardEditor(null); }}>Несохранённые изменения в событии будут потеряны.</Confirm>}
    {airportEditing && airportFlight && <Modal variant="panel" open={airportPanelOpen} title={airportEditing.kind === "before" ? "Приезд в аэропорт" : "Выход из аэропорта"} onClose={() => { if (airportPanelOpen) finishForm(); setAirportPanelOpen(false); setAirportEditing(null); }}>{withHistoryError(<AirportBlockForm flight={airportFlight} days={days} kind={airportEditing.kind} onDirtyChange={updateFormDirty} onCancel={() => { finishForm(); setAirportPanelOpen(false); }} onSave={duration => { const field = airportEditing.kind === "before" ? "airport_before_minutes" : "airport_after_minutes"; change({ items: trip.items.map(item => item.id === airportFlight.id ? { ...item, [field]: duration } : item) }); finishForm(); setAirportPanelOpen(false); }} />)}</Modal>}
    {deleting && <Confirm title="Удалить элемент?" action="Удалить элемент" onClose={() => setDeleting(null)} onConfirm={() => { change({ items: trip.items.filter(i => i.id !== deleting.id) }); if (inlineEditing?.id === deleting.id) closeInlineEditor(); if (editing?.id === deleting.id && itemPanelOpen) closeEditor(); setDeleting(null); }}>«{deleting.title}» будет удалён из маршрута и сметы.{formDirty && (editing?.id === deleting.id || inlineEditing?.id === deleting.id) && " Несохранённые изменения в форме будут потеряны."}</Confirm>}
    {dateRemoval && <Confirm title="Сократить поездку?" action="Удалить дни и сохранить" onClose={restoreDates} onConfirm={() => { setDismissedDateError(error); void save(true); }}><p>Заполненные дни, которые будут удалены:</p><ul className="my-3 list-disc pl-5">{removedDates.map(date => <li key={date}><time dateTime={date}>{formatDate(date)}</time></li>)}</ul><p>Их элементы и заметки будут удалены. Отмена вернёт прежний диапазон поездки и сохранит содержимое дней.</p></Confirm>}
  </FormDraftContext.Provider>;
}
export function TripEditor({ id, mode = "editor", initialStep, initialDay, workspace = false }: { id: string; mode?: "editor" | "builder"; initialStep?: number; initialDay?: string; workspace?: boolean }) {
  const userId = useTripAccount();
  const query = useQuery({
    queryKey: ["editor", userId, id], gcTime: 0, networkMode: "always", refetchOnReconnect: false, refetchOnWindowFocus: false,
    queryFn: async () => {
      if (userId && !navigator.onLine) {
        const active = findDraft(userId, id);
        if (active) return active;
      }
      const document = await tripApi.get(id, userId);
      if (document.id !== id) throw new Error("Сервер вернул другую поездку.");
      return userId
        ? openDraft(userId, document, (id, input, confirm, operationId) => tripApi.save(id, input, confirm, operationId, userId))
        : new DraftSession(document, tripApi.save);
    },
  });
  const url = typeof window === "undefined" ? null : new URLSearchParams(window.location.search);
  const requestedStep = Number(url?.get("step")), urlStep = Number.isInteger(requestedStep) && requestedStep >= 1 && requestedStep <= 6 ? requestedStep : 2;
  const step = initialStep ?? (mode === "builder" ? urlStep : 2);
  const day = initialDay ?? (mode === "builder" ? url?.get("day") ?? undefined : undefined);
  if (query.isPending) return <Loading />;
  if (query.isError && !query.data) return <ErrorNotice error={query.error} retry={() => { void query.refetch(); }} />;
  return <Editor key={`${userId}:${id}:${mode}`} session={query.data} initialMode={mode} initialStep={step} initialDay={day} workspace={workspace} />;
}
