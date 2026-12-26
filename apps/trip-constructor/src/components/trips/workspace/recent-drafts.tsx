import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Pin, PinOff } from "lucide-react";
import { clearDrafts, findDraft } from "@/lib/draft-session";
import { listDrafts, quickDrafts, setPinned } from "@/lib/draft-storage";
import { Confirm, ErrorNotice } from "../ui";

// Check the live queue too: a keystroke may not have reached IndexedDB yet.
export async function requireSynced(user: string | undefined, id: string) {
  if (!user) return;
  const drafts = await listDrafts(user);
  const state = findDraft(user, id)?.getSnapshot();
  if (drafts.some(draft => draft.id === id && draft.pending) ||
      (state && (state.status !== "saved" || state.localStatus !== "saved" || Object.keys(state.forms).length))) {
    throw new Error("Есть несохранённые изменения или незавершённые формы. Откройте поездку, проверьте черновик и дождитесь синхронизации.");
  }
}

export function RecentDrafts({ user }: { user: string }) {
  const query = useQuery({ queryKey: ["recent", user], queryFn: () => listDrafts(user), networkMode: "always", refetchOnWindowFocus: true });
  const [confirm, setConfirm] = useState<{ id?: string; title?: string } | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState(false);
  async function update(action: () => Promise<void>) {
    setBusy(true); setError(null);
    try { await action(); await query.refetch(); }
    catch (e) { setError(e); }
    finally { setConfirm(null); setBusy(false); }
  }
  if (query.isError) return <ErrorNotice error={new Error("Не удалось прочитать поездки на устройстве. Проверьте разрешение на хранение данных.")} retry={() => void query.refetch()} />;
  if (!query.data?.length) return null;
  const quick = quickDrafts(query.data);
  return <section className="mb-6 rounded-xl border border-line p-4" aria-label="Поездки на устройстве">
    <header className="mb-2 flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-semibold">На этом устройстве</h2>
      <button className="subtle-button" disabled={busy} onClick={() => setConfirm({})}>Очистить все мои черновики</button>
    </header>
    <ul className="divide-y divide-line">
      {(all ? query.data : quick).map(row => <li key={row.id} className="flex flex-wrap items-center gap-2 py-1">
        <Link className="text-link mr-auto min-w-0 py-2 [overflow-wrap:anywhere]" href={`/admin/trips/${row.id}?workspace=v2`}>{row.title}</Link>
        {row.pending && <span className="text-sm text-muted">Есть изменения</span>}
        <button className="subtle-button" disabled={busy} onClick={() => void update(() => setPinned(user, row.id, !row.pinned))}>
          {row.pinned ? <PinOff size={16} aria-hidden /> : <Pin size={16} aria-hidden />}{row.pinned ? "Открепить" : "Закрепить"}
        </button>
        <button className="subtle-button" disabled={busy} onClick={() => setConfirm(row)}>Очистить на устройстве</button>
      </li>)}
    </ul>
    {query.data.length > quick.length && <button className="text-link min-h-11" onClick={() => setAll(!all)}>{all ? "Только последние и закреплённые" : "Показать все черновики"}</button>}
    {!!error && <ErrorNotice error={error} />}
    {confirm && <Confirm title="Очистить на устройстве?" action="Очистить" busy={busy} onClose={() => setConfirm(null)}
      onConfirm={() => void update(() => clearDrafts(user, confirm.id))}>
      {confirm.id ? `Черновик «${confirm.title}» будет удалён.` : "Все ваши черновики на этом устройстве будут удалены."}
      {" "}Изменения, ожидающие отправки, и незавершённые формы будут потеряны во всех вкладках. Сохранённые на сервере поездки останутся.
    </Confirm>}
  </section>;
}
