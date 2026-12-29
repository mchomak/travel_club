import type { TripDocument, TripInput, TripUpdate } from "./contracts";
import { ApiError, apiRequest } from "./api";
import { tripApi, tripHeaders, tripInput } from "./trips";
import { clearStored, openStorage, type DraftStorage, type PendingOperation } from "./draft-storage";
import { mergeDraft, rebaseDraft, type Choice, type DraftConflict } from "./draft-merge";
import { programShiftDays } from "./program-dates";

export type SaveTrip = (id: string, trip: TripUpdate, confirm: boolean, operationId?: string) => Promise<TripDocument>;
export interface DraftState {
  access: "checking" | "verified" | "unauthorized" | "forbidden" | "not-found";
  draft: TripInput;
  document: TripDocument;
  dirty: boolean;
  status: "saved" | "dirty" | "saving" | "error" | "conflict";
  error: Error | null;
  localStatus: "writing" | "saved" | "error";
  localError: Error | null;
  forms: Record<string, unknown>;
  conflicts: DraftConflict[];
  canUndo: boolean;
  canRedo: boolean;
}
type Receipt = { version: number; trip: TripInput } | { status: "applied_history_expired"; version: number };
interface Options {
  auto?: boolean;
  checking?: boolean;
  storage?: DraftStorage;
  storageError?: Error;
  reopen?: () => Promise<DraftStorage>;
  get?: () => Promise<TripDocument>;
  receipt?: (id: string) => Promise<Receipt | null>;
  lock?: string;
}
const retryMs = [2000, 5000, 10000];
const asError = (reason: unknown) => reason instanceof Error || reason instanceof DOMException
  ? reason : new Error("Не удалось сохранить. Повторите попытку.");

function describe(reason: unknown) {
  const err = asError(reason);
  if (err instanceof ApiError && err.status === 422 && Array.isArray(err.details)) {
    const field = err.details[0];
    if (field?.field) return new ApiError(422, err.code, field.field.replace(/^body\./, "") + " — " + (field.message || err.message), err.details);
  }
  return err;
}

export class DraftSession {
  private state: DraftState;
  private revision = 0;
  private pending: PendingOperation | null = null;
  private remote: TripDocument | null = null;
  private mergeBase?: TripInput;
  private inFlight: Promise<TripDocument> | null = null;
  private accessCheck: Promise<void> | null = null;
  private listeners = new Set<() => void>();
  private timer?: ReturnType<typeof setTimeout>;
  private firstEdit?: number;
  private failures = 0;
  private blocked = false;
  private stopped = false;
  private past: TripInput[] = [];
  private future: TripInput[] = [];
  private group?: { key: string; at: number };
  private requireSchedule = false;

  constructor(document: TripDocument, private persist: SaveTrip, private options: Options = {}) {
    const local = options.storage?.initial;
    const recover = local && (local.dirty || local.pending);
    const base = local && (recover || local.document.version > document.version) ? local.document : document;
    this.revision = local?.revision ?? 0;
    this.pending = local?.pending ?? null;
    this.mergeBase = local?.mergeBase;
    this.state = {
      access: options.checking ? "checking" : "verified",
      document: base, draft: recover ? local.draft : tripInput(base), dirty: !!recover,
      status: recover ? "dirty" : "saved", error: null, conflicts: [],
      forms: local?.forms ?? {}, canUndo: false, canRedo: false,
      localStatus: options.storageError ? "error" : "saved", localError: options.storageError ?? null,
    };
    if (recover && !this.pending && document.version > base.version) this.integrate(document);
    if (options.storage) void this.checkpoint();
    if (options.auto) {
      for (const event of ["online", "pageshow", "focus"]) window.addEventListener(event, this.wake);
      window.addEventListener("beforeunload", this.protect);
      this.schedule();
    }
  }

  get draft() { return this.state.draft; }
  get document() { return this.state.document; }
  getSnapshot = () => this.state;
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  private emit(next: Partial<DraftState>) {
    if (this.stopped) return;
    if (this.options.storage && (next.draft || next.document || next.forms)) {
      next.localStatus = "writing";
    }
    this.state = { ...this.state, ...next, canUndo: !!this.past.length, canRedo: !!this.future.length };
    this.listeners.forEach(fn => fn());
  }

  // Every mutation enters a single IndexedDB transaction with its own immutable
  // document and queue intent. An older completion must not mark later edits durable.
  private async checkpoint() {
    const storage = this.options.storage;
    if (!storage || this.stopped) return this.options.storageError ?? null;
    const revision = ++this.revision;
    const { document, draft, dirty, forms } = this.state;
    const pending = this.pending;
    try {
      const committed = storage.write({ revision, document, draft, dirty, pending, forms, mergeBase: this.mergeBase });
      if (this.state.localStatus !== "writing") this.emit({ localStatus: "writing" });
      await committed;
      if (revision === this.revision) this.emit({ localStatus: "saved", localError: null });
      return null;
    } catch (reason) {
      const error = asError(reason);
      if (revision === this.revision) this.emit({ localStatus: "error", localError: error });
      return error;
    }
  }
  async retryLocal() {
    if (this.stopped) throw new Error("Сессия редактирования завершена.");
    if (!this.options.storage && this.options.reopen) {
      try {
        const storage = await this.options.reopen();
        if (this.stopped) { storage.release(); return; }
        this.options.storage = storage;
        this.options.storageError = undefined;
        this.revision = storage.initial?.revision ?? this.revision;
      } catch (error) {
        this.emit({ localStatus: "error", localError: asError(error) });
        throw error;
      }
    }
    await this.checkpoint();
    if (this.state.localError) throw this.state.localError;
  }
  setForm(id: string, value: unknown) {
    this.emit({ forms: { ...this.state.forms, [id]: value } });
    void this.checkpoint();
  }
  removeForm(id: string) {
    const forms = { ...this.state.forms };
    delete forms[id];
    this.emit({ forms });
    void this.checkpoint();
  }

  private protect = (event: BeforeUnloadEvent) => {
    if (this.state.localStatus === "saved") return;
    event.preventDefault();
    event.returnValue = "";
  };
  private wake = () => {
    if (this.state.access === "checking" && this.options.get && !this.stopped) {
      void this.recheckAccess();
      return;
    }
    if (!this.blocked && this.state.dirty && this.failures && !this.inFlight) {
      this.failures = 0;
      void this.save().catch(() => {});
    }
  };
  private schedule() {
    if (!this.options.auto || this.stopped || this.blocked || this.state.access !== "verified" || this.inFlight || this.failures || this.state.status !== "dirty") return;
    this.firstEdit ??= Date.now();
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { void this.save().catch(() => {}); }, Math.min(1400, this.firstEdit + 6000 - Date.now()));
  }
  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    if (this.options.auto) {
      for (const event of ["online", "pageshow", "focus"]) window.removeEventListener(event, this.wake);
      window.removeEventListener("beforeunload", this.protect);
    }
    this.options.storage?.release();
    this.listeners.clear();
    this.past = [];
    this.future = [];
  }
  private active() {
    if (this.stopped) throw new Error("Сессия редактирования завершена.");
    if (this.state.access === "checking") throw new Error("\u041f\u0440\u043e\u0432\u0435\u0440\u044f\u0435\u043c \u0434\u043e\u0441\u0442\u0443\u043f.");
    if (this.blocked) throw this.state.error ?? new Error("Войдите снова для синхронизации.");
  }

  private async denyAccess(access: "unauthorized" | "forbidden" | "not-found", error: Error) {
    this.blocked = true;
    clearTimeout(this.timer);
    // Capture the last intent synchronously, then hide sensitive data immediately.
    const saving = this.options.storage ? this.checkpoint() : Promise.resolve(null);
    if (this.stopped) return;
    this.remote = null;
    this.pending = null;
    this.mergeBase = undefined;
    this.past = [];
    this.future = [];
    this.emit({ access, error, status: "error", forms: {}, conflicts: [],
      document: null as unknown as TripDocument, draft: null as unknown as TripInput });
    await saving;
  }

  recheckAccess(): Promise<void> | undefined {
    if (this.stopped || this.blocked || !this.options.get) return;
    return this.accessCheck ??= this.verifyAccess(this.options.get).finally(() => {
      this.accessCheck = null;
    });
  }

  async verifyAccess(get: () => Promise<TripDocument>) {
    try {
      const document = await get();
      if (this.stopped || this.blocked) return;
      if (document.id !== this.document.id) throw new Error("Unexpected trip response.");
      this.emit({ access: "verified", error: null });
      if (this.state.dirty && document.version > this.document.version && !this.pending) this.integrate(document);
      else this.refresh(document);
      this.schedule();
    } catch (reason) {
      if (this.stopped || this.blocked) return;
      const error = describe(reason);
      const status = error instanceof ApiError ? error.status : 0;
      const access = status === 401 ? "unauthorized" : status === 403 ? "forbidden" : status === 404 ? "not-found" : "checking";
      if (access !== "checking") await this.denyAccess(access, error);
      else this.emit({ access, error });
    }
  }

  setScheduleValidation(required: boolean) {
    this.requireSchedule = required;
  }

  change(draft: TripInput, group?: string) {
    if (this.stopped) return;
    if (!group || this.group?.key !== group || Date.now() - this.group.at > 1200) {
      this.past = [...this.past.slice(-49), this.draft];
    }
    this.group = group ? { key: group, at: Date.now() } : undefined;
    this.future = [];
    this.edit(draft);
  }
  undo() {
    const previous = this.past.pop();
    if (!previous) return;
    this.future.push(this.draft);
    this.group = undefined;
    this.edit(previous);
  }
  redo() {
    const next = this.future.pop();
    if (!next) return;
    this.past.push(this.draft);
    this.group = undefined;
    this.edit(next);
  }
  private edit(draft: TripInput) {
    const error = this.blocked || this.failures ? this.state.error : null;
    this.emit({ draft, dirty: true, status: error ? "error" : this.inFlight ? "saving" : "dirty", error });
    if (this.remote) this.integrate(this.remote);
    void this.checkpoint();
    this.schedule();
  }
  refresh(document: TripDocument) {
    if (document.id !== this.document.id) return;
    this.options.storage?.touch?.();
    if (this.state.dirty || this.inFlight || document.version <= this.document.version) {
      void this.checkpoint();
      return;
    }
    this.past = [];
    this.replaceClean(document);
  }
  acceptExternal(document: TripDocument) {
    if (this.state.dirty || this.inFlight || document.id !== this.document.id || document.version <= this.document.version) {
      throw new Error("Нельзя заменить несохранённый или устаревший черновик.");
    }
    this.past = [...this.past.slice(-49), this.draft];
    this.replaceClean(document);
  }
  private replaceClean(document: TripDocument) {
    this.future = [];
    this.group = undefined;
    this.emit({ document, draft: tripInput(document), dirty: false, status: "saved", error: null });
    void this.checkpoint();
  }

  private integrate(document: TripDocument, choice?: Choice, base = this.mergeBase ?? tripInput(this.document)) {
    if (document.id !== this.document.id) throw new Error("Ответ относится к другой поездке.");
    const { draft, conflicts } = mergeDraft(base, this.draft, tripInput(document), choice);
    if (!choice && conflicts.length) {
      this.remote = document;
      this.mergeBase = base;
      this.emit({ status: "conflict", conflicts, dirty: true, error: null });
      return;
    }
    this.remote = null;
    this.mergeBase = undefined;
    // Old history snapshots predate other people's edits; keep the merged
    // document's remote base as the undo point instead of overwriting them.
    this.past = [tripInput(document)];
    this.future = [];
    this.group = undefined;
    this.emit({ document, draft, dirty: true, status: "dirty", conflicts: [], error: null });
  }
  async resolve(choice: Choice) {
    if (!this.remote) throw new Error("Конфликт уже разрешён.");
    this.integrate(this.remote, choice);
    void this.checkpoint();
    return this.save();
  }

  async save(confirm = false): Promise<TripDocument> {
    this.active();
    if (this.inFlight) {
      await this.inFlight;
      return this.state.dirty ? this.save() : this.document;
    }
    if (this.remote) throw new Error("Выберите вариант разрешения конфликта.");
    if (!this.state.dirty) return this.document;
    clearTimeout(this.timer);
    this.firstEdit = undefined;
    const lock = this.options.lock;
    const sending = lock && navigator.locks
      ? navigator.locks.request(lock, () => this.flush(confirm)) : this.flush(confirm);
    this.inFlight = sending.finally(() => {
      this.inFlight = null;
      if (this.state.dirty && this.state.status === "saving") this.emit({ status: "dirty" });
    });
    await this.inFlight;
    return this.state.dirty ? this.save() : this.document;
  }

  private acknowledge(document: TripDocument, sent: TripUpdate) {
    this.active();
    if (document.id !== this.document.id || document.version <= sent.version) throw new Error("Неожиданный ответ сервера.");
    const saved = tripInput(document);
    const draft = rebaseDraft(sent, this.draft, saved);
    const dirty = draft !== saved;
    this.normalizeHistory(sent, saved);
    this.pending = null;
    this.failures = 0;
    this.emit({ document, draft, dirty, status: dirty ? "saving" : "saved", error: null });
  }

  private normalizeHistory(sent: TripUpdate, saved: TripInput) {
    const normalize = (version: TripInput) => rebaseDraft(sent, version, saved);
    this.past = this.past.map(normalize);
    this.future = this.future.map(normalize);
  }

  private async reconcile(operation: PendingOperation, stale: boolean) {
    const current = await this.options.get!();
    this.active();
    if (current.id !== this.document.id || current.version < operation.input.version) throw new Error("Неожиданная версия поездки.");
    const receipt = await this.options.receipt?.(operation.id);
    this.active();
    if (receipt) {
      if (!Number.isInteger(receipt.version) || receipt.version <= operation.input.version ||
          ("status" in receipt ? receipt.status !== "applied_history_expired" : !receipt.trip)) {
        throw new Error("Unexpected receipt response.");
      }
      // Fetch after the compact receipt: it cannot supply the historical document.
      const fresh = "status" in receipt || current.version < receipt.version ? await this.options.get!() : current;
      this.active();
      if (fresh.version < receipt.version || fresh.id !== current.id) throw new Error("Unexpected trip version.");
      if (fresh.version === receipt.version) {
        this.acknowledge(fresh, operation.input);
      } else if ("status" in receipt) {
        if (receipt.status !== "applied_history_expired") throw new Error("Unexpected receipt status.");
        const saved = tripInput(fresh);
        // Test for later edits against the sent snapshot itself. Rebasing onto
        // a shortened current trip can otherwise restore already-removed days.
        const sent: TripInput & Partial<Pick<TripUpdate, "version" | "shift_program_days" | "validate_event_schedule">> = { ...operation.input };
        delete sent.version;
        delete sent.shift_program_days;
        delete sent.validate_event_schedule;
        const hasLaterEdits = rebaseDraft(operation.input, this.draft, sent) !== sent;
        this.pending = null;
        if (!hasLaterEdits) {
          this.past = [];
          this.future = [];
          this.emit({ document: fresh, draft: saved, dirty: false, status: "saved", error: null });
        } else {
          // The historical result is unavailable: compare only edits made after
          // the accepted request against the current authoritative document.
          this.integrate(fresh, undefined, operation.input);
        }
      } else {
        const draft = rebaseDraft(operation.input, this.draft, receipt.trip);
        this.pending = null;
        if (draft === receipt.trip) {
          this.past = [];
          this.future = [];
          this.emit({ document: fresh, draft: tripInput(fresh), dirty: false, status: "saved", error: null });
        } else {
          this.emit({ draft });
          this.integrate(fresh, undefined, receipt.trip);
        }
      }
    } else if (current.version > operation.input.version) {
      if (!stale) throw new Error("Previous save outcome is unknown. Local changes are preserved.");
      this.pending = null;
      this.integrate(current);
    } else if (stale) {
      throw new ApiError(409, "VERSION_CONFLICT", "Не удалось получить актуальную версию.");
    }
    if (!this.pending) this.failures = 0;
    await this.checkpoint();
    if (this.remote) throw new Error("Выберите вариант разрешения конфликта.");
  }

  private async flush(confirm: boolean) {
    this.active();
    this.emit({ status: "saving", error: null });
    try {
      if (this.pending && this.options.get) {
        await this.reconcile(this.pending, false);
        confirm = false;
      }
      let merges = 0;
      while (this.state.dirty) {
        this.active();
        const shift = programShiftDays(this.document, this.draft);
        const previouslyPending = this.pending !== null;
        const operation = this.pending ?? {
          id: crypto.randomUUID(),
          input: {
            ...this.draft, version: this.document.version,
            ...(shift === undefined ? {} : { shift_program_days: shift }),
            ...(this.requireSchedule ? { validate_event_schedule: true } : {}),
          },
          confirm,
        };
        confirm = false;
        this.pending = operation;
        const checkpointError = this.options.storage || this.options.storageError
          ? await this.checkpoint() : null;
        if (checkpointError) {
          // This new operation has not been sent; a retry must capture newer edits.
          if (!previouslyPending) this.pending = null;
          throw checkpointError;
        }
        this.active();
        try {
          const saved = await this.persist(this.document.id, operation.input, operation.confirm,
            this.options.receipt ? operation.id : undefined);
          this.acknowledge(saved, operation.input);
          if (this.options.storage) await this.checkpoint();
        } catch (error) {
          this.active();
          if (error instanceof ApiError && error.code === "OPERATION_HISTORY_EXPIRED" && this.options.get && this.options.receipt && ++merges <= 3) {
            await this.reconcile(operation, false);
            continue;
          }
          if (error instanceof ApiError && error.code === "VERSION_CONFLICT" && this.options.get && ++merges <= 3) {
            await this.reconcile(operation, true);
            continue;
          }
          if (error instanceof ApiError && error.status > 0 && error.status < 500 && ![401, 403, 404, 408].includes(error.status)) {
            this.pending = null;
          }
          throw error;
        }
      }
      return this.document;
    } catch (reason) {
      if (this.stopped || this.remote) throw reason;
      const error = describe(reason);
      const status = error instanceof ApiError ? error.status : 0;
      const access = status === 401 ? "unauthorized" : status === 403 ? "forbidden" : status === 404 ? "not-found" : null;
      if (access) { await this.denyAccess(access, error); throw error; }
      this.emit({ status: "error", error });
      if (!status || status >= 500 || status === 408) {
        const delay = retryMs[this.failures++];
        if (this.options.auto && delay) this.timer = setTimeout(() => { void this.save().catch(() => {}); }, delay);
      } else {
        this.failures = 0;
      }
      if (this.options.storage) await this.checkpoint();
      throw error;
    }
  }
}


// Route changes share the same in-memory session. It stays alive to finish the
// queue even if the user goes back to the list before the debounce expires.
interface Entry { userId: string; tripId: string; session?: DraftSession; opening?: Promise<DraftSession> }
const entries = new Map<string, Entry>();
let sessionGeneration = 0;
let activeAccount: string | undefined;
const keyFor = (userId: string, tripId: string) => userId + "/" + tripId;
let channel: BroadcastChannel | undefined;
type Notice = { userId: string; tripId?: string } | null;

function stopMatching(scope: Notice) {
  sessionGeneration++;
  for (const [key, entry] of entries) {
    if (scope && (entry.userId !== scope.userId || scope.tripId && entry.tripId !== scope.tripId)) continue;
    entries.delete(key);
    entry.session?.stop();
  }
}

function coordination() {
  if (!channel && typeof BroadcastChannel !== "undefined") {
    channel = new BroadcastChannel("constructor-drafts");
    channel.onmessage = ({ data }: MessageEvent<Notice | { login: string }>) => {
      if (data && "login" in data) {
        stopOtherAccounts(data.login);
        window.dispatchEvent(new CustomEvent("constructor-drafts-login", { detail: { userId: data.login } }));
        return;
      }
      stopMatching(data);
      window.dispatchEvent(new CustomEvent(data ? "constructor-drafts-cleared" : "constructor-drafts-closed", { detail: data }));
    };
  }
  return channel;
}

export function subscribeDraftNotices() {
  coordination();
}

function stopOtherAccounts(userId: string) {
  if (activeAccount !== userId) { sessionGeneration++; activeAccount = userId; }
  for (const entry of entries.values()) {
    if (entry.userId !== userId) stopMatching({ userId: entry.userId });
  }
}

export function captureDraftGeneration(userId: string): number {
  stopOtherAccounts(userId);
  return sessionGeneration;
}

export function isDraftGenerationCurrent(generation: number): boolean {
  return generation === sessionGeneration;
}

export function announceDraftLogin(userId: string) {
  stopOtherAccounts(userId);
  coordination()?.postMessage({ login: userId });
}

export function hasUnsafeDrafts(userId: string) {
  return [...entries.values()].some(entry => entry.userId === userId && entry.session
    && entry.session.getSnapshot().localStatus !== "saved");
}

export function closeDrafts(broadcast = true) {
  stopMatching(null);
  activeAccount = undefined;
  if (broadcast) coordination()?.postMessage(null);
  channel?.close();
  channel = undefined;
}

export async function clearDrafts(userId: string, tripId?: string) {
  const scope = { userId, tripId };
  stopMatching(scope);
  await clearStored(userId, tripId);
  coordination()?.postMessage(scope);
}

export function findDraft(userId: string, tripId: string) {
  return entries.get(keyFor(userId, tripId))?.session;
}

export async function openDraft(userId: string, document: TripDocument, persist: SaveTrip): Promise<DraftSession> {
  if (!userId) throw new Error("Сначала войдите в конструктор.");
  coordination();
  stopOtherAccounts(userId);
  const tripId = document.id;
  const key = keyFor(userId, tripId);
  const existing = entries.get(key);
  if (existing?.session) {
    const current = existing.session;
    const { access } = current.getSnapshot();
    if (!["unauthorized", "forbidden", "not-found"].includes(access)) {
      current.refresh(document);
      return current;
    }
    // A successful authenticated GET has re-established access for this user.
    stopMatching({ userId, tripId });
    return openDraft(userId, document, persist);
  }
  if (existing?.opening) return existing.opening;
  const entry: Entry = { userId, tripId };
  entries.set(key, entry);
  entry.opening = (async () => {
    let storage: DraftStorage | undefined;
    let storageError: Error | undefined;
    try { storage = await openStorage(userId, tripId); }
    catch (error) { storageError = asError(error); }
    if (entries.get(key) !== entry) {
      storage?.release();
      throw new Error("Сессия редактирования завершена.");
    }
    const session = new DraftSession(document, persist, {
      storage, storageError, auto: true, lock: "constructor-save/" + key,
      // If opening failed, never overwrite a recovered branch with our new edits.
      reopen: () => openStorage(userId, tripId, Date.now(), true),
      get: () => tripApi.get(tripId, userId),
      receipt: async id => {
        try {
          return await apiRequest<Receipt>("/trips/" + encodeURIComponent(tripId) + "/operations/" + encodeURIComponent(id), {
            headers: { ...tripHeaders(userId), "X-Operation-Receipt-Version": "2" }, signal: AbortSignal.timeout?.(20000),
          });
        } catch (error) {
          if (error instanceof ApiError && error.status === 404) {
            // A 404 can also mean the trip was removed or access was revoked.
            // Recheck the trip before treating the operation as unknown.
            await tripApi.get(tripId, userId);
            return null;
          }
          throw error;
        }
      },
    });
    entry.session = session;
    return session;
  })();
  return entry.opening;
}

// Open only a previously stored branch after the caller has authenticated the account.
export async function openLocalDraft(userId: string, tripId: string, persist: SaveTrip,
  get: () => Promise<TripDocument>): Promise<DraftSession | null> {
  if (!userId) throw new Error("Sign in first.");
  coordination();
  stopOtherAccounts(userId);
  const key = keyFor(userId, tripId);
  const existing = entries.get(key);
  if (existing?.session) { void existing.session.recheckAccess(); return existing.session; }
  if (existing?.opening) return existing.opening;
  const generation = sessionGeneration;
  const storage = await openStorage(userId, tripId);
  if (generation !== sessionGeneration) { storage.release(); throw new Error("Editing session ended."); }
  if (!storage.initial) { storage.release(); return null; }
  if (entries.has(key)) { storage.release(); return entries.get(key)?.session ?? null; }
  const session = new DraftSession(storage.initial.document, persist, {
    storage, auto: true, checking: true, lock: "constructor-save/" + key, get,
    reopen: () => openStorage(userId, tripId, Date.now(), true),
    receipt: async id => {
      try {
        return await apiRequest<Receipt>("/trips/" + encodeURIComponent(tripId) + "/operations/" + encodeURIComponent(id), {
          headers: { ...tripHeaders(userId), "X-Operation-Receipt-Version": "2" }, signal: AbortSignal.timeout?.(20000),
        });
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) {
          // A 404 can also mean the trip was removed or access was revoked.
          // Recheck the trip before treating the operation as unknown.
          await tripApi.get(tripId, userId);
          return null;
        }
        throw error;
      }
    },
  });
  entries.set(key, { userId, tripId, session });
  void session.recheckAccess();
  return session;
}
