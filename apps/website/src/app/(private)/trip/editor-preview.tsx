"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { TripItinerary, type PublicItinerary, type PublicItem } from "./trip-itinerary";

export interface EditorIds { days: { id: string; items: string[] }[]; general_items: string[] }
interface DraftItem { id: string; title: string; description: string; client_note: string; client_meeting_instructions: string | null; client_icon: string | null; client_icon_color: string | null; client_text_color: string | null }
interface DraftDay { id: string; title: string; client_note: string; photo_id: string | null }
export interface PreviewDraft { client_title: string; client_note: string; cover_photo_id: string | null; client_background: string | null; client_intro_color: string | null; days: DraftDay[]; items: DraftItem[] }

const subscribe = () => () => {};
const clientSnapshot = () => true;
const serverSnapshot = () => false;

function anchorRect(target: HTMLElement) {
  const trigger = target.getBoundingClientRect();
  const hero = target.dataset.editorField === "cover" ? target.closest("header")?.getBoundingClientRect() : null;
  return { left: trigger.left, right: trigger.right, top: hero?.top ?? trigger.top, bottom: hero?.bottom ?? trigger.bottom };
}

export function EditorPreview({ initial, ids: initialIds, tripId, photoBase, overviewMapSrc }: { initial: PublicItinerary; ids: EditorIds; tripId: string; photoBase: string; overviewMapSrc: string }) {
  const ready = useSyncExternalStore(subscribe, clientSnapshot, serverSnapshot);
  const [projection, setProjection] = useState({ trip: initial, ids: initialIds });
  const [refreshError, setRefreshError] = useState(false);
  const [draft, setDraft] = useState<PreviewDraft | null>(null);
  const activeTarget = useRef<HTMLElement | null>(null);
  useEffect(() => {
    document.documentElement.classList.add("travel-club-editor-preview");
    let version: number | null = null;
    let request: AbortController | null = null;
    const receive = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== window.parent) return;
      if (event.data?.type === "travel-club:focus-field") { activeTarget.current?.focus({ preventScroll: true }); return; }
      if (event.data?.type !== "travel-club:preview-draft") return;
      setDraft(event.data.draft as PreviewDraft);
      const next = event.data.version;
      if (!Number.isSafeInteger(next) || next <= 0 || next === version) return;
      version = next;
      request?.abort();
      request = new AbortController();
      const active = request;
      void fetch(`/api/trips/${encodeURIComponent(tripId)}/public-preview?editor=true&expected_version=${next}`, { credentials: "same-origin", cache: "no-store", signal: active.signal }).then(async response => {
        if (!response.ok) throw new Error("Preview refresh failed");
        const result = await response.json() as { trip: PublicItinerary; editor_ids: EditorIds };
        if (!active.signal.aborted) { setProjection({ trip: result.trip, ids: result.editor_ids }); setRefreshError(false); }
      }).catch(() => { if (!active.signal.aborted) { version = null; setRefreshError(true); } });
    };
    window.addEventListener("message", receive);
    const reposition = () => {
      const target = activeTarget.current;
      if (!target?.isConnected) return;
      const rect = anchorRect(target);
      window.parent.postMessage({ type: "travel-club:field-position", field: target.dataset.editorField, id: target.dataset.editorId, rect }, window.location.origin);
    };
    window.addEventListener("scroll", reposition, true);
    window.addEventListener("resize", reposition);
    window.parent.postMessage({ type: "travel-club:preview-ready" }, window.location.origin);
    return () => { document.documentElement.classList.remove("travel-club-editor-preview"); request?.abort(); window.removeEventListener("message", receive); window.removeEventListener("scroll", reposition, true); window.removeEventListener("resize", reposition); };
  }, [tripId]);
  const trip = useMemo(() => {
    const { trip: initial, ids } = projection;
    const items = new Map(draft?.items.map(item => [item.id, item]) ?? []);
    const days = new Map(draft?.days.map(day => [day.id, day]) ?? []);
    const updateItem = (item: PublicItem, id: string): PublicItem => {
      const edit = items.get(id);
      return edit ? { ...item, ...edit, editor_id: id } : { ...item, editor_id: id };
    };
    return {
      ...initial,
      ...(draft ? { client_title: draft.client_title, client_note: draft.client_note, cover_photo_id: draft.cover_photo_id, client_background: draft.client_background, client_intro_color: draft.client_intro_color } : {}),
      days: initial.days.map((day, index) => {
        const keys = ids.days[index];
        const edit = keys && days.get(keys.id);
        return { ...day, ...(edit ? { title: edit.title, client_note: edit.client_note, photo_id: edit.photo_id } : {}), editor_id: keys?.id, items: day.items.map((item, itemIndex) => updateItem(item, keys?.items[itemIndex])) };
      }),
      general_items: initial.general_items.map((item, index) => updateItem(item, ids.general_items[index])),
    };
  }, [projection, draft]);
  return <div onKeyDownCapture={event => {
    if ((event.key === "Enter" || event.key === " ") && event.target instanceof HTMLElement && event.target.getAttribute("role") === "button" && event.target.dataset.editorField) { event.preventDefault(); event.target.click(); }
  }} onClickCapture={event => {
    const target = (event.target as Element).closest<HTMLElement>("[data-editor-field]");
    if (!target) return;
    event.preventDefault(); event.stopPropagation();
    activeTarget.current = target;
    const rect = anchorRect(target);
    window.parent.postMessage({ type: "travel-club:edit-field", field: target.dataset.editorField, id: target.dataset.editorId, rect }, window.location.origin);
  }}>{refreshError && <p role="status">Не удалось обновить предпросмотр. Сохраните изменения и повторите попытку.</p>}<TripItinerary trip={trip} photoBase={photoBase} overviewMapSrc={overviewMapSrc} editing photoEditorReady={ready} /></div>;
}
