import type { TripDocument, TripInput, TripUpdate } from "./contracts";

export interface PendingOperation { id: string; input: TripUpdate; confirm: boolean }
export interface StoredDraft {
  mergeBase?: TripInput;
  document: TripDocument;
  draft: TripInput;
  dirty: boolean;
  revision: number;
  pending: PendingOperation | null;
  forms: Record<string, unknown>;
}
export interface DraftStorage {
  initial?: StoredDraft;
  touch?(): void;
  write(data: StoredDraft): Promise<void>;
  release(): void;
}
export interface DraftSummary { id: string; title: string; openedAt: number; pinned: boolean; pending: boolean }
interface Branch extends DraftSummary { branch: string; revision: number; dirty: boolean }

const schema = 1;
const environment = () => location.origin + "/" + process.env.NODE_ENV;
const scope = (userId: string, tripId?: string) =>
  tripId ? [environment(), userId, tripId] : [environment(), userId];
function range(userId: string, tripId?: string) {
  const prefix = scope(userId, tripId);
  return IDBKeyRange.bound(prefix, [...prefix, []], false, true);
}

function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("constructor-drafts", schema);
    let blocked = false;
    request.onupgradeneeded = () => {
      request.result.createObjectStore("branches");
      request.result.createObjectStore("documents");
    };
    request.onblocked = () => {
      blocked = true;
      reject(new Error("Закройте старые вкладки конструктора для обновления хранилища."));
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      if (blocked) return db.close();
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

// Wait for transaction completion. A successful put request alone may still be rolled back.
function transaction<T>(db: IDBDatabase, mode: IDBTransactionMode, work: (
  branches: IDBObjectStore, documents: IDBObjectStore, result: (value: T) => void,
) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(["branches", "documents"], mode);
    let value: T;
    tx.oncomplete = () => resolve(value);
    tx.onabort = () => reject(tx.error ?? new Error("Черновик очищен или изменён в другой вкладке."));
    work(tx.objectStore("branches"), tx.objectStore("documents"), result => { value = result; });
  });
}

async function summaries(userId: string, tripId?: string): Promise<Branch[]> {
  const db = await database();
  try {
    return await transaction<Branch[]>(db, "readonly", (index, _, result) => {
      const get = index.getAll(range(userId, tripId));
      get.onsuccess = () => result(get.result);
    });
  } finally { db.close(); }
}

export async function listDrafts(userId: string): Promise<DraftSummary[]> {
  const rows = await summaries(userId);
  const trips = new Map<string, DraftSummary>();
  for (const { id, title, pinned, pending, openedAt } of rows.sort((a, b) => b.openedAt - a.openedAt)) {
    const existing = trips.get(id);
    if (!existing) trips.set(id, { id, title, pinned, pending, openedAt });
    else existing.pending ||= pending;
  }
  return [...trips.values()];
}

export function quickDrafts(list: DraftSummary[]) {
  const recent = [...list].sort((a, b) => b.openedAt - a.openedAt);
  return [...recent.filter(t => t.pinned), ...recent.slice(0, 10).filter(t => !t.pinned)];
}

async function updateRows(userId: string, tripId?: string, action: "clear" | "synced" | boolean = "clear") {
  const db = await database();
  try {
    await transaction<void>(db, "readwrite", (index, documents) => {
      const cursor = index.openCursor(range(userId, tripId));
      cursor.onsuccess = () => {
        const row = cursor.result;
        if (!row) return;
        if (typeof action === "boolean") row.update({ ...row.value, pinned: action });
        else if (action === "clear" || !row.value.pending) {
          documents.delete(row.primaryKey);
          row.delete();
        }
        row.continue();
      };
    });
  } finally { db.close(); }
}

export const setPinned = (userId: string, tripId: string, pinned: boolean) => updateRows(userId, tripId, pinned);
export const clearStored = (userId: string, tripId?: string) => updateRows(userId, tripId);
export const deleteSyncedDrafts = (userId: string, tripId: string) => updateRows(userId, tripId, "synced");

// A live tab owns a branch until logout or page destruction. With no Web Locks,
// the transaction's revision guard below detects races before replacing a row.
async function claim(key: string[]): Promise<(() => void) | null> {
  if (!navigator.locks) return () => {};
  return new Promise((resolve, reject) => {
    void navigator.locks.request(JSON.stringify(key), { ifAvailable: true }, lock => {
      if (!lock) return resolve(null);
      return new Promise<void>(release => resolve(release));
    }).catch(reject);
  });
}

function safeSnapshot(value: StoredDraft): StoredDraft {
  // Draft forms contain serializable field values only. Keep photo UUIDs, never payloads.
  return JSON.parse(JSON.stringify(value, (name, field) =>
    /(^|_)(token|cookie|secret|password|authorization|access_token|refresh_token|photos|files|base64)$/i.test(name)
      || field instanceof Blob || field instanceof ArrayBuffer || ArrayBuffer.isView(field)
      || typeof field === "string" && field.startsWith("data:image/") ? undefined : field));
}

function validInput(value: unknown): value is TripInput {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const input = value as Record<string, unknown>;
  const rows = (key: string, identity: string) => Array.isArray(input[key]) && input[key].every(row =>
    row && typeof row === "object" && typeof row[identity] === "string" && row[identity]);
  const place = (value: unknown) => value == null || typeof value === "object" && !Array.isArray(value)
    && typeof (value as Record<string, unknown>).name === "string"
    && typeof (value as Record<string, unknown>).address === "string"
    && typeof (value as Record<string, unknown>).latitude === "number"
    && Number.isFinite((value as Record<string, unknown>).latitude)
    && typeof (value as Record<string, unknown>).longitude === "number"
    && Number.isFinite((value as Record<string, unknown>).longitude)
    && ["geoapify", "manual", "google_link"].includes(String((value as Record<string, unknown>).provider));
  return rows("days", "id") && (input.days as Record<string, unknown>[]).every(day =>
      typeof day.date === "string" && !!day.date && place(day.map_start) && place(day.map_end)
      && (day.map_leg_modes === undefined || Array.isArray(day.map_leg_modes)))
    && rows("items", "id") && (input.items as Record<string, unknown>[]).every(item =>
      typeof item.type === "string" && typeof item.calculation_mode === "string" && typeof item.currency === "string"
      && typeof item.unit_price === "string" && typeof item.quantity === "string"
      && place(item.map_place) && place(item.map_end_place)
      && (item.stages === undefined || Array.isArray(item.stages)))
    && rows("rates", "currency") && (input.rates as Record<string, unknown>[]).every(rate => typeof rate.rate === "string")
    && ["notes", "tasks", "contacts"].every(key => input[key] === undefined || rows(key, "id"))
    && ["internal_title", "start_date", "end_date", "base_currency", "pricing_mode", "pricing_percent"]
      .every(key => typeof input[key] === "string")
    && typeof input.participants === "number";
}

function validStored(value: StoredDraft, tripId: string): boolean {
  const document = value.document;
  return validInput(value.draft) && validInput(document) && document.id === tripId
    && typeof document.created_by === "string" && !!document.created_by
    && Number.isSafeInteger(document.version) && document.version > 0
    && !!document.calculation && typeof document.calculation === "object"
    && Array.isArray(document.calculation.items) && Array.isArray(document.calculation.days)
    && Number.isSafeInteger(value.revision) && value.revision >= 0
    && typeof value.dirty === "boolean" && !!value.forms && typeof value.forms === "object" && !Array.isArray(value.forms)
    && (!value.mergeBase || validInput(value.mergeBase))
    && (value.pending === null || !!value.pending && typeof value.pending.id === "string"
      && !!value.pending.id && validInput(value.pending.input) && Number.isSafeInteger(value.pending.input.version)
      && typeof value.pending.confirm === "boolean");
}

export async function openStorage(userId: string, tripId: string, openedAt = Date.now(), fresh = false): Promise<DraftStorage> {
  const rows = await summaries(userId, tripId);
  const prefix = scope(userId, tripId);
  if (rows.some(row => row.id !== tripId || typeof row.branch !== "string" || !row.branch)) {
    throw new Error("Invalid saved draft.");
  }
  const priorities = rows.sort((a, b) => Number(b.dirty) - Number(a.dirty) ||
    Number(b.pending) - Number(a.pending) || b.openedAt - a.openedAt);
  for (const branch of [...(fresh ? [] : priorities.map(row => row.branch)), crypto.randomUUID()]) {
    const key = [...prefix, branch];
    const release = await claim(key);
    if (!release) continue;
    let db: IDBDatabase | undefined;
    try {
      db = await database();
      const initial = await transaction<StoredDraft | undefined>(db, "readonly", (_, documents, result) => {
        const get = documents.get(key);
        get.onsuccess = () => result(get.result);
      });
      if (initial && !validStored(initial, tripId)) {
        throw new Error("Не удалось прочитать сохранённый черновик.");
      }
      let revision = initial?.revision;
      let target = key;
      const connection = db;
      return {
        initial,
        touch() { openedAt = Date.now(); },
        release() { connection.close(); release(); },
        write(data) {
          const snapshot = safeSnapshot(data);
          return transaction<void>(connection, "readwrite", (index, documents) => {
            const get = index.get(target);
            get.onsuccess = () => {
              const row: Branch | undefined = get.result;
              if (!row && revision !== undefined || revision !== undefined && data.revision <= revision) {
                index.transaction.abort();
                return;
              }
              // Without Web Locks two tabs may start on the same revision.
              // Keep both copies on contention, but never resurrect a cleared row.
              const next = row?.revision === revision ? target : [...prefix, crypto.randomUUID()];
              const summary: Branch = {
                id: tripId, branch: next[next.length - 1], revision: data.revision, title: data.draft.internal_title, openedAt,
                pinned: row?.pinned ?? rows[0]?.pinned ?? false,
                dirty: data.dirty, pending: data.dirty || !!data.pending || !!Object.keys(data.forms).length,
              };
              index.put(summary, next);
              documents.put(snapshot, next);
              index.transaction.addEventListener("complete", () => { target = next; revision = data.revision; });
            };
          });
        },
      };
    } catch (error) {
      db?.close();
      release();
      throw error;
    }
  }
  throw new Error("Не удалось открыть локальную копию поездки.");
}
