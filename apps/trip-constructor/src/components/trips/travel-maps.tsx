"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, apiRequest } from "@/lib/api";
import styles from "./travel-maps.module.css";

type Candidate = { source_key: string; source_hash: string; label: string };
type Stop = Candidate & { confirmed: boolean; confirmation?: string };
type MapStatus = { status: "missing" | "needs_confirmation" | "current" | "stale" | "generating" | "error"; message: string | null; candidates: Candidate[]; stops: Stop[]; generated_at: string | null; size_bytes: number | null };
type Result = { name: string; address: string | null; confirmation: string };
const labels: Record<MapStatus["status"], string> = { missing: "Не создана", needs_confirmation: "Требуется подтверждение точек", current: "Актуальна", stale: "Устарела", generating: "Создаётся", error: "Ошибка" };
function serviceError(error: unknown) {
 if (error instanceof ApiError) {
  if (error.code === "provider_not_configured") return "Для поиска мест нужен серверный ключ Geoapify. Проверьте настройки сервера.";
  if (error.code === "provider_access_denied") return "Geoapify отклонил запрос. Проверьте серверный ключ и ограничения доступа в настройках Geoapify.";
  if (error.code === "provider_rate_limited" || error.status === 429) return "Достигнут лимит запросов к сервису карт. Повторите позже.";
  if (error.status === 401 || error.status === 403) return "Нет доступа к сервису карт. Проверьте настройки доступа и повторите.";
 }
 return "Сервис карт временно недоступен. Проверьте подключение и повторите позже.";
}

export function TravelMaps({ id, dirty, version, onDirtyChange }: { id: string; dirty: boolean; version: number; onDirtyChange?: (dirty: boolean) => void }) {
 const base = `/trips/${encodeURIComponent(id)}/static-maps/overview`;
 const [open, setOpen] = useState(false), [data, setData] = useState<MapStatus | null>(null);
 const [stops, setStops] = useState<Stop[]>([]), [changed, setChanged] = useState(false), [busy, setBusy] = useState(false);
 const [error, setError] = useState("");
 const [searchKey, setSearchKey] = useState<number | null>(null), [query, setQuery] = useState(""), [results, setResults] = useState<Result[]>([]);
 const [imageError, setImageError] = useState(false);
 const changedRef = useRef(false);
 const revisionRef = useRef(0);
 const apply = useCallback((value: MapStatus) => { revisionRef.current++; setData(value); setStops(value.stops); setChanged(false); changedRef.current = false; onDirtyChange?.(false); setImageError(false); }, [onDirtyChange]);
 useEffect(() => {
  if (!open) return;
  if (changedRef.current) { setError("Выбор остановок ещё не сохранён. Сохраните его или перечитайте состояние карты."); return; }
  let active = true;
  const revision = revisionRef.current;
  apiRequest<MapStatus>(base).then(value => { if (active && revisionRef.current === revision) apply(value); }).catch(() => { if (active && revisionRef.current === revision) setError("Не удалось загрузить состояние карты. Закройте и откройте блок снова."); });
  return () => { active = false; };
 }, [apply, base, open, version]);
 async function refresh() {
  setBusy(true); setError("");
  try { apply(await apiRequest<MapStatus>(base)); }
  catch { setError("Не удалось загрузить состояние карты. Повторите попытку."); }
  finally { setBusy(false); }
 }
 async function save() {
  setBusy(true); setError("");
  try { apply(await apiRequest<MapStatus>(`${base}/selection`, { method: "PUT", body: JSON.stringify({ stops: stops.map(({source_key, source_hash, confirmation}) => ({ source_key, source_hash, ...(confirmation ? {confirmation} : {}) })) }) })); }
  catch { setError("Не удалось сохранить остановки. Проверьте сохранённый маршрут и повторите."); }
  finally { setBusy(false); }
 }
 async function generate() {
  setBusy(true); setError("");
  try { apply(await apiRequest<MapStatus>(`${base}/generate`, { method: "POST" })); }
  catch (reason) { setError(serviceError(reason)); }
  finally { setBusy(false); }
 }
 async function search(stop: Stop, index: number, text: string) {
  setBusy(true); setError(""); setSearchKey(index); setResults([]);
  try { const value = await apiRequest<{results: Result[]}>(`${base}/search?source_key=${encodeURIComponent(stop.source_key)}&q=${encodeURIComponent(text)}`); setResults(value.results); if (!value.results.length) setError("Места не найдены. Уточните название или адрес и повторите поиск."); }
  catch (reason) { setError(serviceError(reason)); }
  finally { setBusy(false); }
 }
 function update(next: Stop[]) { revisionRef.current++; setStops(next); setChanged(true); changedRef.current = true; onDirtyChange?.(true); }
 function move(index: number, offset: number) { setSearchKey(null); setResults([]); const next = [...stops]; [next[index], next[index + offset]] = [next[index + offset], next[index]]; update(next); }
 const locked = busy || dirty || data?.status === "generating";
 return <details className={styles.block} open={open} onToggle={event => setOpen(event.currentTarget.open)}>
  <summary>Карты путешествия</summary>
  <div className={styles.content}><h3>Обзорная карта</h3><p>Выберите основные остановки в порядке путешествия и подтвердите каждое место. Карта использует сохранённый маршрут. Повторы одной остановки используют одно и то же подтверждённое место.</p>
  {dirty && <p role="status">Сначала сохраните изменения поездки и завершите открытые формы.</p>}
  {!data && !error && <p role="status">Загружаем состояние карты…</p>}
  {data && <><p role="status"><strong>{labels[data.status]}</strong>{data.message && ` · ${data.message}`}</p>
   {data.status === "current" && data.generated_at && <p>Создана: {new Date(data.generated_at).toLocaleString("ru-RU")}{data.size_bytes != null && ` · ${(data.size_bytes / 1024).toFixed(0)} КБ`}</p>}
   {/* The protected image must be fetched by the browser with its admin session. */}
   {/* eslint-disable-next-line @next/next/no-img-element */}
   {data.status === "current" && !dirty && !changed && !imageError && <img className={styles.preview} src={`/api${base}/image?v=${encodeURIComponent(data.generated_at ?? "")}`} alt={`Обзорная карта: ${data.stops.map(stop => stop.label).join(", ")}`} width={800} height={600} onError={() => setImageError(true)} />}
   {imageError && <p role="status">Не удалось загрузить изображение карты. Обновите состояние блока.</p>}
   <fieldset disabled={locked}><legend>Основные остановки (до 12)</legend>
    {!data.candidates.length && <p>В сохранённом маршруте пока нет доступных мест.</p>}
    {data.candidates.map(candidate => <div className={styles.candidate} key={candidate.source_key}><span>{candidate.label}</span><button type="button" className="text-link" disabled={stops.length >= 12} onClick={() => { const existing = stops.find(stop => stop.source_key === candidate.source_key && stop.source_hash === candidate.source_hash && stop.confirmed); update([...stops, existing ? {...existing} : {...candidate, confirmed: false}]); }} aria-label={`Добавить ${candidate.label}`}>Добавить</button></div>)}
    {stops.length > 0 && <ol className={styles.stops}>{stops.map((stop, index) => <li key={index}><div><strong>{stop.label}</strong> · {stop.confirmed ? "Подтверждено" : "Нужно подтвердить"}{!data.candidates.some(c => c.source_key === stop.source_key && c.source_hash === stop.source_hash) && " · маршрут изменился, удалите и выберите снова"}</div>
     <div className={styles.actions}><button type="button" className="text-link" disabled={index === 0} onClick={() => move(index, -1)} aria-label={`Переместить ${stop.label} выше`}>Выше</button><button type="button" className="text-link" disabled={index === stops.length - 1} onClick={() => move(index, 1)} aria-label={`Переместить ${stop.label} ниже`}>Ниже</button><button type="button" className="text-link" onClick={() => { setSearchKey(index); setQuery(stop.label); setResults([]); }} aria-label={`Уточнить ${stop.label}`}>Уточнить место</button><button type="button" className="text-link" onClick={() => { setSearchKey(null); setResults([]); update(stops.filter((_, i) => i !== index)); }} aria-label={`Удалить ${stop.label}`}>Удалить</button></div>
     {searchKey === index && <div><label>Название или адрес<input value={query} onChange={event => setQuery(event.target.value)} /></label><button type="button" className="secondary-button" onClick={() => void search(stop, index, query)} aria-label={`Найти ${stop.label}`}>Найти</button>{results.map((result, i) => <button type="button" className={styles.result} key={i} onClick={() => { update(stops.map(item => item.source_key === stop.source_key && item.source_hash === stop.source_hash ? {...item, confirmed: true, confirmation: result.confirmation} : item)); setSearchKey(null); setResults([]); }}>{result.name}{result.address && `, ${result.address}`}</button>)}</div>}
     {searchKey !== index && !stop.confirmed && <button type="button" className="text-link" onClick={() => { setQuery(stop.label); void search(stop, index, stop.label); }} aria-label={`Найти ${stop.label}`}>Найти место</button>}
    </li>)}</ol>}
    <div className={styles.actions}><button type="button" className="secondary-button" disabled={!changed} onClick={() => void save()}>Сохранить остановки</button><button type="button" className="primary-button" disabled={changed || !stops.length || stops.some(stop => !stop.confirmed) || data.status === "current"} onClick={() => void generate()}>{busy ? "Выполняется…" : data.status === "stale" || data.status === "error" ? "Обновить карту" : "Сгенерировать карту"}</button></div>
   </fieldset>{data.status === "current" && !changed && <p>Карта уже соответствует сохранённым остановкам.</p>}{changed && <p>Сохраните выбор остановок перед генерацией. Перечитывание отменит несохранённый выбор.</p>}</>}
  <button type="button" className="text-link" disabled={busy} onClick={() => void refresh()}>{changed ? "Отменить выбор и перечитать карту" : "Обновить состояние карты"}</button>
  {error && <p role="alert" className="text-danger">{error}</p>}</div>
 </details>;
}
