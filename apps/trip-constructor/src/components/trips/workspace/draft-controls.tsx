import { useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { Check, CloudOff, Redo2, Undo2 } from "lucide-react";
import { ApiError } from "@/lib/api";
import type { TripDocument, TripRevision } from "@/lib/contracts";
import type { DraftSession, DraftState } from "@/lib/draft-session";
import { tripApi } from "@/lib/trips";
import { formatDate } from "@/lib/trip-ui";
import { Confirm, ErrorNotice, Loading, Modal, useTripAccount } from "../ui";
import { formLabel, type FormDraft } from "./form-drafts";

const labels: Record<string, string> = {
  internal_title: "Название поездки", title: "Название", participants: "Участники",
  pricing_percent: "Процент", pricing_mode: "Способ расчёта", unit_price: "Цена за единицу",
  quantity: "Количество", currency: "Валюта", rates: "Курсы валют", base_currency: "Базовая валюта",
  start_date: "Даты поездки", end_date: "Окончание поездки", start_time: "Начало", end_time: "Окончание",
  position: "Порядок", internal_note: "Внутренняя заметка", client_note: "Заметка для клиента",
  items: "События", days: "Дни", contacts: "Контакты", notes: "Заметки", tasks: "Задачи",
};

function conflictField(path: string, state: DraftState) {
  const [scope, id] = path.split(".");
  const object = scope === "items" ? state.draft.items.find(item => item.id === id)?.title
    : scope === "days" ? state.draft.days.find(day => day.id === id)?.date : null;
  const field = path.split(".").at(-1) ?? path;
  return [object ?? (id ? labels[scope] : null), labels[field] ?? (field === id && object ? "" : field)].filter(Boolean).join(" · ");
}

function conflictValue(value: unknown): ReactNode {
  if (value === undefined) return "Удалено";
  if (value === null || value === "") return "Не указано";
  if (typeof value === "boolean") return value ? "Да" : "Нет";
  if (typeof value !== "object") return String(value);
  const summary = Array.isArray(value)
    ? value.map(entry => entry?.title ?? entry?.date ?? entry?.text ?? entry?.currency ?? entry?.name ?? entry?.id ?? String(entry)).join(" → ")
    : Object.entries(value).filter(([key, v]) => v != null && v !== "" && (labels[key] || key === "date" || key === "rate"))
      .map(([key, v]) => `${labels[key] ?? key} · ${typeof v === "object" ? JSON.stringify(v) : v}`).join(", ");
  return <>{summary}<details><summary className="text-link cursor-pointer py-3">Все поля</summary>
    <pre className="whitespace-pre-wrap text-xs">{JSON.stringify(value, null, 2)}</pre></details></>;
}

function Conflicts({ session, state, close }: { session: DraftSession; state: DraftState; close: () => void }) {
  const [busy, setBusy] = useState(false);
  async function resolve(choice: "local" | "server") {
    setBusy(true);
    try { await session.resolve(choice); }
    catch { /* The session retains the draft and exposes the error. */ }
    finally { setBusy(false); close(); }
  }
  return <Modal title="Разрешить конфликт" onClose={close} onRequestClose={() => !busy}>
    <div className="modal-body space-y-5">
      <p>Выберите одну сторону для всех спорных полей. Остальные изменения объединятся. После проверки сервер пересчитает смету.</p>
      {state.conflicts.map(({ path, reason, local, server }, index) =>
        <section key={path + index} className="[overflow-wrap:anywhere]">
          <strong>{conflictField(path, state)}</strong><p className="text-sm text-muted">{reason}</p>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <div className="min-w-0 rounded-lg border border-line p-3"><h3 className="mb-2 text-sm text-muted">На устройстве</h3>{conflictValue(local)}</div>
            <div className="min-w-0 rounded-lg border border-line p-3"><h3 className="mb-2 text-sm text-muted">На сервере</h3>{conflictValue(server)}</div>
          </div>
        </section>)}
      <p className="text-sm text-muted">Выбранные значения заменят вторую версию спорных полей. Если выбрано удаление, элемент исчезнет из маршрута и сметы. Закройте окно, чтобы решить позже.</p>
      <div className="flex flex-wrap gap-2">
        <button className="primary-button" disabled={busy} onClick={() => void resolve("local")}>Оставить мои изменения</button>
        <button className="secondary-button" disabled={busy} onClick={() => void resolve("server")}>Принять серверные изменения</button>
      </div>
    </div>
  </Modal>;
}

function Versions({ session, apply, close }: { session: DraftSession; apply: (doc: TripDocument) => void; close: () => void }) {
  const user = useTripAccount();
  const [current] = useState(session.document);
  const [cutoff] = useState(() => new Date(Date.now() - 21 * 24 * 60 * 60 * 1000).toLocaleDateString("ru-RU"));
  const history = useQuery({ queryKey: ["trip-history", user, current.id, current.version], gcTime: 0,
    queryFn: () => tripApi.history(current.id, user) });
  const [target, setTarget] = useState<TripRevision | null>(null);
  const [removed, setRemoved] = useState<string[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  async function restore() {
    if (!target) return;
    setBusy(true); setError(null);
    try {
      const state = session.getSnapshot();
      if (state.status !== "saved" || state.document.version !== current.version) throw new Error("Сначала синхронизируйте поездку и снова откройте историю.");
      const result = await tripApi.restore(current.id, target.id, current.version, !!removed, user);
      apply(result);
      close();
    } catch (e) {
      if (e instanceof ApiError && e.code === "DATE_REMOVAL_REQUIRED" && !removed) {
        const dates = (e.details as { dates?: unknown })?.dates;
        setRemoved(Array.isArray(dates) ? dates.filter(date => typeof date === "string") : []);
      } else {
        setError(e instanceof ApiError && e.status === 404
          ? new Error("Версия недоступна: возможно, истёк 21-дневный срок хранения истории. Обновите список версий.") : e);
        setTarget(null);
      }
    } finally { setBusy(false); }
  }
  return <Modal title="История версий" onClose={close} onRequestClose={() => !busy}>
    <div className="modal-body">
      <p className="text-sm text-muted">Подробная история хранится 21 день (примерная граница по времени устройства: {cutoff}). Старые версии могут быть недоступны для восстановления; текущая поездка сохраняется.</p>
      {history.isPending ? <Loading>Загружаем версии…</Loading> : history.isError
        ? <ErrorNotice error={history.error} retry={() => void history.refetch()} />
        : !history.data.length ? <p>Пока нет предыдущих сохранений.</p>
        : <ul className="divide-y divide-line">{history.data.map(row => <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div><strong>Версия {row.trip_version}</strong><p className="text-sm text-muted">{row.author || "Автор неизвестен"} · {new Date(row.created_at).toLocaleString("ru-RU")}</p></div>
          {row.trip_version === current.version ? <span>Текущая</span>
            : <button className="secondary-button" onClick={() => { setRemoved(null); setTarget(row); }}>Восстановить версию {row.trip_version}</button>}
        </li>)}</ul>}
      {!!error && <ErrorNotice error={error} />}
      {target && <Confirm title={removed ? "Сократить поездку?" : `Восстановить версию ${target.trip_version}?`}
        action={removed ? "Удалить дни и восстановить" : "Восстановить"} onClose={() => { if (!busy) setTarget(null); }}
        busy={busy} onConfirm={() => void restore()}>
        {removed && <p>Будут удалены заполненные дни и связанные события. {removed.map(date => formatDate(date)).join(", ")}</p>}
        Появится новая версия с пересчитанной сметой. Действующая ссылка сохранится. Предыдущую версию можно вернуть, пока она доступна в истории.
      </Confirm>}
    </div>
  </Modal>;
}

export function DraftControls({ state, session, active, blocked, recover, apply, children, historyOpen, onHistoryClose, saveLabel, toolbarTarget, compactStatus = false }: {
  state: DraftState; session: DraftSession; active: string; blocked: boolean; children: ReactNode;
  recover: (id: string, form: FormDraft) => void; apply: (doc: TripDocument) => void;
  historyOpen: boolean; onHistoryClose: () => void; saveLabel: string; toolbarTarget: HTMLElement | null; compactStatus?: boolean;
}) {
  const [panel, setPanel] = useState<"conflict" | null>(null);
  const [discard, setDiscard] = useState<string | null>(null);
  const local = state.localStatus === "saved" ? "На устройстве" : state.localStatus === "writing" ? "Запись на устройство…" : "Ошибка записи";
  const conflict = state.status === "conflict";
  const statusText = `${saveLabel} · ${local}${state.access === "verified" && state.status === "saved" ? ` · На сервере · v${state.document.version}` : ""}`;
  const toolbar = <div className="flex flex-wrap items-center gap-2">
      <div data-testid="draft-status" role="status" aria-label={statusText} title={statusText} className="mr-auto flex min-h-11 items-center gap-2 text-sm text-muted">
        {state.access === "verified" && state.status === "saved" && state.localStatus === "saved" ? <Check size={18} aria-hidden /> : <CloudOff size={18} aria-hidden />}
        {!compactStatus && <span>{statusText}</span>}
      </div>
      <button className="secondary-button" aria-label="Отменить изменение" title="Отменить изменение" disabled={blocked || conflict || !state.canUndo} onClick={() => session.undo()}><Undo2 size={18} aria-hidden /></button>
      <button className="secondary-button" aria-label="Повторить изменение" title="Повторить изменение" disabled={blocked || conflict || !state.canRedo} onClick={() => session.redo()}><Redo2 size={18} aria-hidden /></button>
      {children}
    </div>;
  return <>
    {toolbarTarget ? createPortal(toolbar, toolbarTarget) : toolbar}
    {state.localStatus === "error" && <div className="finance-warning mb-3" role="alert">
      Не удалось записать черновик на устройство. При закрытии страницы изменения могут пропасть. {state.localError?.message}
      <button className="secondary-button ml-2" onClick={() => void session.retryLocal().then(() => session.save()).catch(() => {})}>Повторить запись и синхронизацию</button>
    </div>}
    {conflict && <div className="finance-warning mb-3 flex flex-wrap items-center justify-between gap-3" role="alert">
      Поездку изменили в другом окне. Сравните версии перед сохранением.
      <button className="primary-button" disabled={blocked} onClick={() => setPanel("conflict")}>Разрешить конфликт</button>
    </div>}
    {Object.entries(state.forms).filter(([id]) => id !== active).map(([id, form]) =>
      <div key={id} className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-line p-3">
        <p className="mr-auto text-sm [overflow-wrap:anywhere]">Не применено · {formLabel(form as FormDraft)}</p>
        <button className="secondary-button" disabled={blocked} onClick={() => recover(id, form as FormDraft)}>Восстановить форму</button>
        <button className="subtle-button text-danger" onClick={() => setDiscard(id)}>Удалить форму</button>
      </div>)}
    {discard && <Confirm title="Удалить незавершённую форму?" action="Удалить форму" onClose={() => setDiscard(null)}
      onConfirm={() => { session.removeForm(discard); setDiscard(null); }}>Введённые в эту форму данные будут потеряны. Поездка останется без изменений.</Confirm>}
    {historyOpen && <Versions session={session} apply={apply} close={onHistoryClose} />}
    {panel === "conflict" && conflict && <Conflicts session={session} state={state} close={() => setPanel(null)} />}
  </>;
}
