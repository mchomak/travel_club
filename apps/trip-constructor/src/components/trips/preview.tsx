"use client";
import { useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Copy, ExternalLink } from "lucide-react";
import { tripApi } from "@/lib/trips";
import { ApiError } from "@/lib/api";
import { findDraft } from "@/lib/draft-session";
import { requireSynced } from "./workspace/recent-drafts";
import { Confirm, ErrorNotice, Field, Loading, useTripAccount } from "./ui";

type LinkAction = "issue" | "rotate" | "revoke";

export function TripPreview({ id, embedded = false, revision, blocked = false }: { id: string; embedded?: boolean; revision?: number; blocked?: boolean }) {
  const client = useQueryClient();
  const user = useTripAccount();
  const document = useQuery({ queryKey: ["preview-version", id, user, revision], enabled: !blocked, queryFn: async () => {
    await requireSynced(user, id);
    const current = await tripApi.get(id, user);
    const editor = user && findDraft(user, id);
    if (editor && editor.document.version !== current.version) throw new Error("Версия изменилась. Откройте поездку и проверьте её перед выдачей ссылки.");
    return current;
  }, gcTime: 0 });
  const key = ["public-link-status", id];
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const blockedRef = useRef(blocked);
  useLayoutEffect(() => { blockedRef.current = blocked; }, [blocked]);
  const status = useQuery({ queryKey: key, queryFn: () => tripApi.linkStatus(id, user), gcTime: 0, refetchOnWindowFocus: !busy });
  const token = status.data?.token;
  const websiteOrigin = process.env.NEXT_PUBLIC_WEBSITE_URL;
  const previewPath = `/trip/preview/${encodeURIComponent(id)}?expected_version=${document.data?.version ?? ""}`;
  const previewUrl = websiteOrigin ? new URL(previewPath, websiteOrigin).href : previewPath;
  const clientOrigin = websiteOrigin || (typeof window === "undefined" ? "" : window.location.origin);
  const url = token && clientOrigin ? new URL(`/trip/${encodeURIComponent(token)}`, clientOrigin).href : "";
  const [confirmation, setConfirmation] = useState<"rotate" | "revoke" | null>(null);
  const [error, setError] = useState("");
  const [blockers, setBlockers] = useState<string[]>([]);
  const [feedback, setFeedback] = useState("");
  const [mapWarning, setMapWarning] = useState("");

  async function changeLink(action: LinkAction) {
    if (busyRef.current || blocked) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    setBlockers([]);
    setFeedback("");
    setMapWarning("");
    try {
      if (!document.data) return;
      let version = document.data.version;
      const editor = user && findDraft(user, id);
      const intended = editor ? JSON.stringify(editor.getSnapshot().draft) : null;
      if (editor) {
        const before = editor.getSnapshot();
        if (Object.keys(before.forms).length) throw new Error("Сначала примените или отмените изменения в открытой форме.");
        if (before.dirty || before.status === "saving") {
          const saved = await editor.save();
          if (JSON.stringify(editor.getSnapshot().draft) !== intended) throw new Error("Черновик изменился во время сохранения. Проверьте его перед публикацией.");
          version = saved.version;
        }
      }
      await requireSynced(user, id);
      await client.cancelQueries({ queryKey: key });
      if (blockedRef.current) throw new Error("Черновик изменился во время подготовки. Проверьте его перед публикацией.");
      if (editor) {
        const current = editor.getSnapshot();
        if (JSON.stringify(current.draft) !== intended || current.dirty || current.status !== "saved" ||
            current.document.version !== version || Object.keys(current.forms).length) {
          throw new Error("Черновик изменился во время подготовки. Проверьте его перед публикацией.");
        }
      }
      if (action === "revoke") {
        await tripApi.revokeLink(id, version, user);
        await status.refetch();
      } else {
        const result = action === "issue" ? await tripApi.issueLink(id, version, user) : await tripApi.rotateLink(id, version, user);
        await status.refetch();
        setMapWarning(result.map_warning ?? "");
      }
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === "PUBLICATION_NOT_READY" && cause.details && typeof cause.details === "object" && "blockers" in cause.details) {
        const items = (cause.details as { blockers?: unknown }).blockers;
        if (Array.isArray(items)) setBlockers(items.map(item => typeof item === "string" ? item : item?.message || item?.title).filter((item): item is string => typeof item === "string"));
      }
      // A lost response may follow a successful mutation. Check before offering another action.
      setError(cause instanceof ApiError && cause.status === 409
        ? "Поездка изменилась. Вернитесь в редактор и проверьте новую версию перед изменением ссылки."
        : cause instanceof Error ? cause.message : "Не удалось подтвердить изменение ссылки. Проверьте её состояние и повторите действие.");
      await status.refetch();
    } finally {
      setConfirmation(null);
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setFeedback("Ссылка скопирована.");
    } catch {
      setFeedback("Выделите и скопируйте ссылку в поле выше.");
    }
  }

  return <section className="new-trip">
    {!embedded && <Link className="back-link" href={`/admin/trips/${id}`}><ArrowLeft size={17} aria-hidden />К редактированию</Link>}
    <header className="page-heading"><div><h1>Клиентский вид</h1>
      <p>Клиент видит только опубликованную версию. Доступ есть у каждого, кому передали ссылку.</p>
    </div>{document.data && <a className="secondary-button" href={previewUrl} target="_blank" rel="noopener noreferrer"><ExternalLink size={17} aria-hidden />Предпросмотр черновика</a>}</header>
    {blocked && <p role="status">Дождитесь сохранения черновика и завершения загрузки фото перед публикацией.</p>}
    {document.isError && !blocked ? <ErrorNotice error={document.error} retry={() => void document.refetch()} />
      : (document.isPending && !blocked) || status.isPending ? <Loading>Проверяем ссылку…</Loading>
      : status.isError ? <ErrorNotice error={status.error} retry={() => { void status.refetch(); }} />
      : <div className="grid gap-4">
        <h2 className="text-xl font-semibold">{status.data.active ? "Ссылка действует" : "Доступ по ссылке закрыт"}</h2>
        {status.data.published_at && <p>Опубликована версия {status.data.published_version} · {new Date(status.data.published_at).toLocaleString("ru-RU")}</p>}
        {status.data.active && status.data.has_changes && <p role="status">Есть неопубликованные изменения.</p>}
        {status.data.active && url && <>
          <Field label="Ссылка для клиента">
            <input readOnly value={url} onFocus={event => event.target.select()} />
          </Field>
          <div className="flex flex-wrap gap-3">
            <a className="primary-button" href={url} target="_blank" rel="noopener noreferrer"><ExternalLink size={17} aria-hidden />Открыть опубликованное</a>
            <button className="secondary-button" onClick={copy} disabled={busy}><Copy size={17} aria-hidden />Скопировать ссылку</button>
          </div>
        </>}
        <div className="flex flex-wrap gap-3">
          {status.data.active ? <>
            <button className="primary-button" disabled={busy || blocked || !document.data} onClick={() => { void changeLink("issue"); }}>Обновить публикацию</button>
            <button className="secondary-button" disabled={busy || blocked || !document.data} onClick={() => setConfirmation("rotate")}>Заменить ссылку</button>
            <button className="secondary-button" disabled={busy || blocked || !document.data} onClick={() => setConfirmation("revoke")}>Отключить ссылку</button>
          </> : <button className="primary-button" disabled={busy || blocked || !document.data} onClick={() => { void changeLink("issue"); }}>Опубликовать</button>}
        </div>
      </div>}
    {feedback && <p role="status" className="mt-4">{feedback}</p>}
    {mapWarning && <p role="alert" className="finance-warning mt-4">Публикация создана, но карта недоступна: {mapWarning} Вернитесь в редактор, чтобы проверить карту.</p>}
    {error && <p role="alert" className="text-danger mt-4">{error}</p>}
    {blockers.length > 0 && <div><ul>{blockers.map((message, index) => <li key={index}>{message}</li>)}</ul><Link className="text-link" href={`/admin/trips/${id}?workspace=v2`}>Вернуться к проверке поездки</Link></div>}
    {confirmation && <Confirm
      title={confirmation === "rotate" ? "Заменить ссылку?" : "Отключить ссылку?"}
      action={confirmation === "rotate" ? "Заменить" : "Отключить"}
      busy={busy} onConfirm={() => { void changeLink(confirmation); }} onClose={() => { if (!busy) setConfirmation(null); }}>
      {confirmation === "rotate" ? "Прежняя ссылка перестанет работать. Передайте клиенту новый адрес." : "Клиент больше не сможет открыть программу по этой ссылке."}
    </Confirm>}
  </section>;
}
