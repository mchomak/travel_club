import { afterEach, expect, test, vi } from "vitest";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { ApiError } from "./api";
import { vectors } from "../test-fixtures";
import type { TripDocument, TripInput } from "./contracts";
import { calculateTrip } from "./pricing";
import { announceDraftLogin, closeDrafts, DraftSession, findDraft, openDraft, openLocalDraft, type SaveTrip } from "./draft-session";
import { listDrafts, openStorage } from "./draft-storage";
import { tripInput } from "./trips";
import { emptyDay, newItem } from "./trip-ui";
import { shiftProgram } from "./program-dates";

test("external reimport replaces only a clean draft and preserves unsaved edits", () => {
  const input = vectors.cases[0].input as TripInput;
  const doc = { ...input, id: "trip", version: 1, created_by: "user", created_at: "", updated_at: "", calculation: calculateTrip(input), items: [] } as TripDocument;
  const session = new DraftSession(doc, vi.fn());
  session.acceptExternal({ ...doc, version: 2, internal_title: "Импорт" });
  expect(session.getSnapshot()).toMatchObject({ document: { version: 2 }, draft: { internal_title: "Импорт" }, dirty: false });
  session.change({ ...session.draft, internal_title: "Ручное изменение" });
  expect(() => session.acceptExternal({ ...doc, version: 3 })).toThrow();
  expect(session.draft.internal_title).toBe("Ручное изменение");
});

test("save serializes changes made in flight and waits for the latest draft", async () => {
  const input = vectors.cases[0].input as TripInput;
  const doc = { ...input, id: "trip", version: 1, created_by: "user", created_at: "", updated_at: "", calculation: calculateTrip(input), items: [] } as TripDocument;
  let release!: (doc: TripDocument) => void;
  const persist = vi.fn().mockImplementationOnce(() => new Promise<TripDocument>(resolve => { release = resolve; })).mockImplementationOnce(async (_id, data) => ({ ...doc, ...data, version: 3 }));
  const session = new DraftSession(doc, persist);
  session.change({ ...session.draft, internal_title: "Первое изменение" });
  const pending = session.save();
  session.change({ ...session.draft, internal_title: "Свежий ввод" });
  expect(persist).toHaveBeenCalledTimes(1);
  release({ ...doc, internal_title: "Первое изменение", version: 2 });
  await pending;
  expect(persist.mock.calls[1][1]).toMatchObject({ internal_title: "Свежий ввод", version: 2 });
  expect(session.draft.internal_title).toBe("Свежий ввод");
});

test("an edit queued by the final acknowledgement cannot leave the session saving forever", async () => {
  const input = vectors.cases[0].input as TripInput;
  const doc = { ...input, id: "trip", version: 1, created_by: "user", created_at: "", updated_at: "", calculation: calculateTrip(input), items: [] } as TripDocument;
  const persist = vi.fn(async (_id, update) => ({ ...doc, ...update, version: update.version + 1 }));
  const session = new DraftSession(doc, persist);
  let queued = false;
  session.subscribe(() => {
    if (session.getSnapshot().status === "saved" && !queued) {
      queued = true;
      queueMicrotask(() => session.change({ ...session.draft, internal_title: "После ответа" }));
    }
  });
  session.change({ ...session.draft, internal_title: "До ответа" });
  await session.save();
  expect(session.getSnapshot().status).not.toBe("saving");
  await session.save();
  expect(session.getSnapshot()).toMatchObject({ dirty: false, status: "saved", draft: { internal_title: "После ответа" } });
  expect(persist).toHaveBeenCalledTimes(2);
});

afterEach(() => {
  closeDrafts();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function fixture() {
  const input = vectors.cases[0].input as TripInput;
  return { ...input, id: "trip", version: 1, created_by: "user", created_at: "", updated_at: "",
    calculation: calculateTrip(input), items: [] } as TripDocument;
}

function indexedDBForTest() {
  vi.stubGlobal("indexedDB", new IDBFactory());
  vi.stubGlobal("IDBKeyRange", IDBKeyRange);
}

test("a one-day program shift and its undo keep the original day IDs across acknowledgements", async () => {
  const original = {
    ...fixture(), start_date: "2028-02-28", end_date: "2028-03-01",
    days: ["2028-02-28", "2028-02-29", "2028-03-01"].map(emptyDay),
  };
  const persist = vi.fn<SaveTrip>(async (_id, input) => ({
    ...original, ...input, items: [], version: input.version + 1,
  }));
  const session = new DraftSession(original, persist);
  session.change(shiftProgram(session.draft, "2028-02-29"));
  await session.save();
  expect(persist.mock.calls[0][1]).toMatchObject({ version: 1, shift_program_days: 1 });
  expect(session.draft.days.map(day => day.id)).toEqual(original.days.map(day => day.id));
  expect(session.draft.days.map(day => day.date)).toEqual(["2028-02-29", "2028-03-01", "2028-03-02"]);
  session.undo();
  await session.save();
  expect(persist.mock.calls[1][1]).toMatchObject({ version: 2, shift_program_days: -1 });
  expect(session.draft.days.map(day => day.date)).toEqual(original.days.map(day => day.date));
  expect(session.draft.days.map(day => day.id)).toEqual(original.days.map(day => day.id));
});

test("conflicting program shifts require a choice and save against the newer date and version", async () => {
  const original = {
    ...fixture(), start_date: "2028-02-28", end_date: "2028-03-01",
    days: ["2028-02-28", "2028-02-29", "2028-03-01"].map(emptyDay),
  };
  const remote: TripDocument = {
    ...original, ...shiftProgram(original, "2028-03-01"), items: [], version: 2,
  };
  const persist = vi.fn<SaveTrip>()
    .mockRejectedValueOnce(new ApiError(409, "VERSION_CONFLICT", "Поездка обновлена"))
    .mockImplementation(async (_id, input) => ({ ...remote, ...input, items: [], version: 3 }));
  const session = new DraftSession(original, persist, { get: async () => remote });
  session.change(shiftProgram(session.draft, "2028-02-29"));
  await expect(session.save()).rejects.toThrow();
  expect(session.getSnapshot().status).toBe("conflict");
  expect(persist).toHaveBeenCalledTimes(1);
  await session.resolve("local");
  expect(persist.mock.calls[1][1]).toMatchObject({ version: 2, shift_program_days: -1 });
  expect(session.draft.days.map(day => day.id)).toEqual(original.days.map(day => day.id));
  expect(session.draft.start_date).toBe("2028-02-29");
});

test("A in flight, then B and C, persists only A and C and restores C from IndexedDB", async () => {
  indexedDBForTest();
  const doc = fixture();
  const sent = Promise.withResolvers<void>();
  const response = Promise.withResolvers<TripDocument>();
  const persist = vi.fn<SaveTrip>()
    .mockImplementationOnce(() => { sent.resolve(); return response.promise; })
    .mockImplementationOnce(async (_, data) => ({ ...doc, internal_title: data.internal_title, version: 3 }));
  const session = await openDraft("a", doc, persist);
  session.change({ ...session.draft, internal_title: "A" });
  const flush = session.save();
  await sent.promise;
  session.change({ ...session.draft, internal_title: "B" });
  session.change({ ...session.draft, internal_title: "C" });
  session.setForm("new", { title: "Not applied" });
  session.setForm("other", { title: "Cancelled" });
  session.removeForm("other");
  response.resolve({ ...doc, internal_title: "A", version: 2, client_title: "Generated" });
  await flush;
  expect(persist).toHaveBeenCalledTimes(2);
  expect(persist.mock.calls[1][1]).toMatchObject({ version: 2, internal_title: "C", client_title: "Generated" });
  closeDrafts();
  const stored = await openStorage("a", doc.id);
  expect(stored.initial).toMatchObject({ document: { version: 3 }, draft: { internal_title: "C" }, dirty: false });
  expect(stored.initial?.forms).toEqual({ new: { title: "Not applied" } });
  stored.release();
});

test("checkpoint before PUT survives logout, isolates users and reconciles a committed timeout once", async () => {
  indexedDBForTest();
  const doc = fixture();
  const saved = { ...doc, internal_title: "A", version: 2 };
  const persist = vi.fn<SaveTrip>().mockRejectedValue(new ApiError(0, "NETWORK_ERROR", "Offline"));
  const session = await openDraft("a", doc, persist);
  session.change({ ...session.draft, internal_title: "A" });
  await expect(session.save()).rejects.toThrow("Offline");
  const operation = persist.mock.calls[0][3];
  expect(operation).toBeTruthy();
  closeDrafts();
  const other = await openDraft("b", doc, persist);
  expect(other.draft.internal_title).toBe(doc.internal_title);
  closeDrafts();
  const read = vi.fn().mockResolvedValueOnce(Response.json(saved))
    .mockResolvedValueOnce(Response.json({ version: 2, trip: tripInput(saved) }));
  vi.stubGlobal("fetch", read);
  const reopened = await openDraft("a", saved, persist);
  await reopened.save();
  expect(read.mock.calls.map(([url]) => url)).toEqual(["/api/trips/trip", "/api/trips/trip/operations/" + operation]);
  expect(read.mock.calls[0][1].headers["X-Trip-Account"]).toBe("a");
  expect(read.mock.calls[1][1].headers["X-Operation-Receipt-Version"]).toBe("2");
  expect(persist).toHaveBeenCalledTimes(1);
  expect(reopened.getSnapshot()).toMatchObject({ dirty: false, document: { version: 2 } });
});

test("quota failure retains applied edits and forms, explicit retry writes them", async () => {
  const write = vi.fn().mockRejectedValue(new DOMException("Full", "QuotaExceededError"));
  const session = new DraftSession(fixture(), vi.fn(), { storage: { write, release: vi.fn() } });
  session.change({ ...session.draft, internal_title: "A" });
  session.setForm("form", { text: "new" });
  await expect(session.retryLocal()).rejects.toThrow("Full");
  expect(session.getSnapshot()).toMatchObject({ localStatus: "error", dirty: true });
  write.mockResolvedValue(undefined);
  await session.retryLocal();
  expect(session.getSnapshot().localStatus).toBe("saved");
  expect(write.mock.calls.at(-1)?.[0]).toMatchObject({ draft: { internal_title: "A" }, forms: { form: { text: "new" } } });
  session.stop();
});

test.each([401, 403, 404, 422])("HTTP %s blocks retries on focus and timers", async status => {
  vi.useFakeTimers();
  const save = vi.fn().mockRejectedValue(new ApiError(status, "REJECTED", "Rejected",
    [{ field: "body.items.0.quantity", message: "Недопустимое значение" }]));
  const session = new DraftSession(fixture(), save, { auto: true });
  session.change({ ...session.draft, internal_title: "A" });
  await vi.advanceTimersByTimeAsync(1500);
  window.dispatchEvent(new Event("focus"));
  window.dispatchEvent(new Event("online"));
  await vi.advanceTimersByTimeAsync(60000);
  expect(save).toHaveBeenCalledTimes(1);
  expect(session.getSnapshot().dirty).toBe(true);
  if (status === 422) expect(session.getSnapshot().error?.message).toContain("items.0.quantity");
  if (status === 401) {
    await expect(session.save()).rejects.toThrow();
    expect(save).toHaveBeenCalledTimes(1);
  }
  session.stop();
});

test("autosave debounces but bounds continuous edits and groups undo/redo across acknowledgements", async () => {
  vi.useFakeTimers();
  const doc = fixture();
  const persist = vi.fn<SaveTrip>(async (_, data) => ({ ...doc, internal_title: data.internal_title, version: data.version + 1 }));
  const session = new DraftSession(doc, persist, { auto: true });
  for (let i = 0; i < 12; i++) {
    session.change({ ...session.draft, internal_title: String(i) }, "typing");
    await vi.advanceTimersByTimeAsync(500);
  }
  expect(persist).toHaveBeenCalledTimes(1);
  expect(session.getSnapshot().dirty).toBe(false);
  session.undo();
  expect(session.draft.internal_title).toBe(doc.internal_title);
  expect(session.getSnapshot()).toMatchObject({ dirty: true, canRedo: true });
  session.redo();
  expect(session.draft.internal_title).toBe("11");
  session.undo();
  session.change({ ...session.draft, internal_title: "New" });
  expect(session.getSnapshot().canRedo).toBe(false);
  session.stop();
});

test("ordinary conflicting fields keep the latest local edit and independent server fields", async () => {
  const doc = fixture();
  const remote = { ...doc, internal_title: "Theirs", client_note: "S", version: 2 };
  const persist = vi.fn<SaveTrip>().mockRejectedValueOnce(new ApiError(409, "VERSION_CONFLICT", "Conflict"))
    .mockResolvedValueOnce({ ...remote, internal_title: "Mine", internal_note: "L", version: 3 });
  const session = new DraftSession(doc, persist, { get: async () => remote });
  session.change({ ...session.draft, internal_title: "Mine", internal_note: "L" });
  await session.save(true);
  expect(persist.mock.calls[1][1]).toMatchObject({ internal_title: "Mine", client_note: "S", internal_note: "L", version: 2 });
  expect(persist.mock.calls[1][2]).toBe(false);
  session.stop();
});


test("generated days and normalized values alone never cause another PUT or disappear on undo", async () => {
  const doc = fixture();
  const added = { ...doc.days[0], id: "generated", date: "2030-03-04" };
  const saved = { ...doc, version: 2, days: [...doc.days, added], internal_title: "A", pricing_percent: "10.0000" };
  const persist = vi.fn<SaveTrip>().mockResolvedValueOnce(saved);
  const session = new DraftSession(doc, persist);
  session.change({ ...session.draft, internal_title: " A " });
  await session.save();
  expect(persist).toHaveBeenCalledTimes(1);
  expect(session.getSnapshot()).toMatchObject({ dirty: false, draft: { internal_title: "A" } });
  session.undo();
  expect(session.draft).toMatchObject({ internal_title: doc.internal_title, days: saved.days, pricing_percent: "10.0000" });
});

test("bounded retry pauses, then focus checks the server before replay of the exact pending operation", async () => {
  vi.useFakeTimers();
  const doc = fixture();
  const persist = vi.fn<SaveTrip>().mockRejectedValue(new ApiError(503, "BUSY", "Offline"));
  const get = vi.fn().mockResolvedValue(doc);
  const session = new DraftSession(doc, persist, { auto: true, get, receipt: async () => null });
  session.change({ ...session.draft, internal_title: "A" });
  await vi.advanceTimersByTimeAsync(1399);
  expect(persist).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(persist).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(60000);
  expect(persist).toHaveBeenCalledTimes(4);
  expect(get).toHaveBeenCalledTimes(3);
  persist.mockResolvedValueOnce({ ...doc, version: 2, internal_title: "A" });
  window.dispatchEvent(new Event("focus"));
  await vi.advanceTimersByTimeAsync(0);
  expect(get).toHaveBeenCalledTimes(4);
  expect(persist.mock.calls[4]).toEqual(persist.mock.calls[0]);
  expect(session.getSnapshot().dirty).toBe(false);
  session.stop();
});

test("a confirmed timeout followed by an unrelated server revision preserves later edits", async () => {
  const doc = fixture();
  const saved = { ...doc, internal_title: "A", version: 2 };
  const remote = { ...saved, client_note: "S", version: 3 };
  const persist = vi.fn<SaveTrip>().mockRejectedValueOnce(new ApiError(0, "NETWORK_ERROR", "Offline"))
    .mockResolvedValueOnce({ ...remote, internal_title: "B", version: 4 });
  const session = new DraftSession(doc, persist, {
    get: async () => remote, receipt: async () => ({ version: 2, trip: tripInput(saved) }),
  });
  session.change({ ...session.draft, internal_title: "A" });
  await expect(session.save()).rejects.toThrow("Offline");
  session.change({ ...session.draft, internal_title: "B" });
  await session.save();
  expect(persist.mock.calls[1][1]).toMatchObject({ version: 3, internal_title: "B", client_note: "S" });
  expect(persist.mock.calls[1][3]).not.toBe(persist.mock.calls[0][3]);
});


test("passive refetch clears stale undo, explicit history restore remains undoable", async () => {
  indexedDBForTest();
  const doc = fixture();
  const restored = { ...doc, internal_title: "Restored", version: 2 };
  const newer = { ...doc, internal_title: "Another editor", version: 3 };
  const session = await openDraft("a", doc, vi.fn());
  session.acceptExternal(restored);
  expect(session.getSnapshot().canUndo).toBe(true);
  const reopened = await openDraft("a", newer, vi.fn());
  expect(reopened).toBe(session);
  expect(reopened.getSnapshot()).toMatchObject({ canUndo: false, canRedo: false, dirty: false });
  session.undo();
  expect(session.draft.internal_title).toBe("Another editor");
  session.acceptExternal({ ...restored, version: 4 });
  session.undo();
  expect(session.draft.internal_title).toBe("Another editor");
  expect(session.getSnapshot().dirty).toBe(true);
});


test("opening a cached session updates recent trips without replacing a dirty draft", async () => {
  indexedDBForTest();
  const doc = fixture();
  const now = vi.spyOn(Date, "now").mockReturnValue(100);
  try {
    const session = await openDraft("a", doc, vi.fn());
    session.change({ ...session.draft, internal_title: "Edit" });
    await openDraft("a", { ...doc, id: "another" }, vi.fn());
    now.mockReturnValue(300);
    expect(await openDraft("a", doc, vi.fn())).toBe(session);
    expect(session.draft.internal_title).toBe("Edit");
    expect((await listDrafts("a"))[0]).toMatchObject({ id: "trip", openedAt: 300 });
  } finally { now.mockRestore(); }
});


test("login notices keep same-account tabs and stop other accounts before their next PUT", async () => {
  indexedDBForTest();
  const postMessage = vi.fn();
  let deliver!: (message: { data: { login: string } }) => void;
  vi.stubGlobal("BroadcastChannel", class {
    postMessage = postMessage;
    set onmessage(fn: typeof deliver) { deliver = fn; }
    close() {}
  });
  const doc = fixture();
  const persist = vi.fn<SaveTrip>();
  const session = await openDraft("a", doc, persist);
  session.change({ ...session.draft, internal_title: "A" });
  announceDraftLogin("a");
  expect(postMessage).toHaveBeenCalledWith({ login: "a" });
  deliver({ data: { login: "a" } });
  expect(findDraft("a", doc.id)).toBe(session);
  const listener = vi.fn();
  window.addEventListener("constructor-drafts-login", listener, { once: true });
  deliver({ data: { login: "b" } });
  expect(listener.mock.calls[0][0].detail).toEqual({ userId: "b" });
  expect(findDraft("a", doc.id)).toBeUndefined();
  await expect(session.save()).rejects.toThrow();
  expect(persist).not.toHaveBeenCalled();
});


test("undo during confirmed date reduction restores the removed day and both linked events", async () => {
  const base = fixture();
  const first = emptyDay("2027-01-03"), last = emptyDay("2027-01-04");
  const amounts = { original_amount: "0", rate_used: "1", normalized_amount: "0" };
  const doc = { ...base, start_date: first.date, end_date: last.date, days: [first, last],
    items: [{ ...newItem("meal", last, "RUB", last.date), ...amounts },
      { ...newItem("train_bus", first, "RUB", first.date), end_day_id: last.id, ...amounts }] };
  const response = Promise.withResolvers<TripDocument>();
  const persist = vi.fn<SaveTrip>().mockReturnValueOnce(response.promise).mockResolvedValueOnce({ ...doc, version: 3 });
  const session = new DraftSession(doc, persist);
  session.change({ ...session.draft, end_date: first.date });
  const saving = session.save(true);
  session.undo();
  response.resolve({ ...doc, version: 2, days: [first], items: [], end_date: first.date });
  await saving;
  expect(persist.mock.calls[1][1]).toMatchObject({ version: 2, end_date: last.date, days: [first, last],
    items: [{ day_id: last.id }, { day_id: first.id, end_day_id: last.id }] });
  expect(persist.mock.calls[1][2]).toBe(false);
});


test("no subscriber sees an edited field or a new form as durable before its own transaction completes", async () => {
  const doc = fixture();
  const writes: ReturnType<typeof Promise.withResolvers<void>>[] = [];
  const session = new DraftSession(doc, vi.fn(), { storage: {
    write() {
      const result = Promise.withResolvers<void>();
      writes.push(result);
      return result.promise;
    },
    release: vi.fn(),
  } });
  writes[0].resolve();
  await writes[0].promise;
  const saved: string[] = [];
  session.subscribe(() => {
    const { localStatus, draft, forms } = session.getSnapshot();
    if (localStatus === "saved") saved.push(draft.pricing_percent + " " + Object.keys(forms).length);
  });
  for (const pricing_percent of ["10", "20", "30"]) session.change({ ...session.draft, pricing_percent });
  session.setForm("x", { title: "draft" });
  for (const write of writes.slice(1, -1)) {
    write.resolve();
    await write.promise;
  }
  expect(saved).toEqual([]);
  writes[4].resolve();
  await writes[4].promise;
  expect(saved).toEqual(["30 1"]);
});

test("local recovery waits for access before sending and denial wins over a late success", async () => {
  const doc = fixture();
  const persist = vi.fn<SaveTrip>();
  const session = new DraftSession(doc, persist, { checking: true });
  session.change({ ...session.draft, internal_title: "Local" });
  await expect(session.save()).rejects.toThrow();
  expect(persist).not.toHaveBeenCalled();
  let release!: (document: TripDocument) => void;
  const late = session.verifyAccess(() => new Promise(resolve => { release = resolve; }));
  await session.verifyAccess(async () => { throw new ApiError(403, "FORBIDDEN", "Denied"); });
  release(doc);
  await late;
  expect(session.getSnapshot()).toMatchObject({ access: "forbidden", dirty: true, draft: null, document: null, forms: {} });
  await expect(session.save()).rejects.toThrow();
  expect(persist).not.toHaveBeenCalled();
});


test("opens persisted local changes while server verification is pending", async () => {
  indexedDBForTest();
  const doc = fixture();
  const storage = await openStorage("owner", doc.id);
  await storage.write({ document: doc, draft: { ...tripInput(doc), internal_title: "Offline edit" },
    dirty: true, revision: 1, pending: null, forms: { note: "unfinished" } });
  storage.release();
  let release!: (document: TripDocument) => void;
  const persist = vi.fn<SaveTrip>();
  const session = await openLocalDraft("owner", doc.id, persist,
    () => new Promise(resolve => { release = resolve; }));
  expect(session?.getSnapshot()).toMatchObject({ access: "checking", dirty: true,
    draft: { internal_title: "Offline edit" }, forms: { note: "unfinished" } });
  await expect(session!.save()).rejects.toThrow();
  expect(persist).not.toHaveBeenCalled();
  release(doc);
  await vi.waitFor(() => expect(session!.getSnapshot().access).toBe("verified"));
});

test("an absent receipt after a timeout and newer server version keeps the operation unresolved", async () => {
  const doc = fixture();
  const persist = vi.fn<SaveTrip>().mockRejectedValueOnce(new ApiError(0, "NETWORK_ERROR", "Offline"));
  const session = new DraftSession(doc, persist, { get: async () => ({ ...doc, version: 2 }), receipt: async () => null });
  session.change({ ...session.draft, internal_title: "Local" });
  await expect(session.save()).rejects.toThrow();
  await expect(session.save()).rejects.toThrow("unknown");
  expect(persist).toHaveBeenCalledTimes(1);
  expect(session.getSnapshot()).toMatchObject({ dirty: true, draft: { internal_title: "Local" } });
});

test("access denial clears memory while retaining the stored local branch", async () => {
  indexedDBForTest();
  const doc = fixture();
  const storage = await openStorage("owner", doc.id);
  await storage.write({ document: doc, draft: tripInput(doc), dirty: false, revision: 1, pending: null, forms: {} });
  storage.release();
  let reject!: (error: Error) => void;
  const session = await openLocalDraft("owner", doc.id, vi.fn(), () => new Promise((_resolve, fail) => { reject = fail; }));
  session!.change({ ...session!.draft, internal_title: "Keep offline" });
  session!.setForm("editor", { text: "Unfinished" });
  reject(new ApiError(403, "FORBIDDEN", "Denied"));
  await vi.waitFor(() => expect(session!.getSnapshot().access).toBe("forbidden"));
  expect(session!.getSnapshot()).toMatchObject({ draft: null, document: null, forms: {} });
  closeDrafts();
  const recovered = await openStorage("owner", doc.id);
  expect(recovered.initial).toMatchObject({ draft: { internal_title: "Keep offline" }, forms: { editor: { text: "Unfinished" } } });
  recovered.release();
});

test("failed intent checkpoint blocks PUT and retry sends the latest edit", async () => {
  const doc = fixture();
  const write = vi.fn().mockRejectedValue(new DOMException("Full", "QuotaExceededError"));
  const persist = vi.fn<SaveTrip>(async (_id, update) => ({ ...doc, internal_title: update.internal_title, version: 2 }));
  const session = new DraftSession(doc, persist, { storage: { write, release: vi.fn() } });
  session.change({ ...session.draft, internal_title: "First" });
  await expect(session.save()).rejects.toThrow("Full");
  expect(persist).not.toHaveBeenCalled();
  session.change({ ...session.draft, internal_title: "Latest" });
  write.mockResolvedValue(undefined);
  await session.retryLocal();
  await session.save();
  expect(persist).toHaveBeenCalledTimes(1);
  expect(persist.mock.calls[0][1].internal_title).toBe("Latest");
  expect(session.getSnapshot()).toMatchObject({ dirty: false, draft: { internal_title: "Latest" } });
  session.stop();
});


test("access denial hides sensitive memory without waiting for storage", async () => {
  const doc = fixture();
  let finish!: () => void;
  const write = vi.fn().mockImplementation(() => new Promise<void>(resolve => { finish = resolve; }));
  const session = new DraftSession(doc, vi.fn(), { storage: { write, release: vi.fn() }, checking: true });
  session.change({ ...session.draft, internal_title: "Sensitive" });
  const denied = session.verifyAccess(async () => { throw new ApiError(403, "FORBIDDEN", "Denied"); });
  await Promise.resolve();
  expect(session.getSnapshot()).toMatchObject({ access: "forbidden", document: null, draft: null, forms: {} });
  expect(write.mock.calls.at(-1)?.[0].draft.internal_title).toBe("Sensitive");
  finish();
  await denied;
  session.stop();
});

test("account switch and logout invalidate an opening before any session exists", async () => {
  const { captureDraftGeneration, isDraftGenerationCurrent } = await import("./draft-session");
  const first = captureDraftGeneration("old-account");
  expect(isDraftGenerationCurrent(first)).toBe(true);
  captureDraftGeneration("new-account");
  expect(isDraftGenerationCurrent(first)).toBe(false);
  const second = captureDraftGeneration("new-account");
  closeDrafts(false);
  expect(isDraftGenerationCurrent(second)).toBe(false);
});


test("expired receipt rebases only later edits over a newer server version", async () => {
  const doc = fixture();
  const remote = { ...doc, version: 3, internal_title: "Accepted", client_title: "Server edit" };
  const persist = vi.fn<SaveTrip>().mockRejectedValueOnce(new ApiError(0, "NETWORK_ERROR", "Offline"))
    .mockImplementation(async (_id, input) => ({ ...remote, ...input, items: [], version: 4 }));
  const session = new DraftSession(doc, persist, { get: async () => remote,
    receipt: async () => ({ status: "applied_history_expired", version: 2 }) });
  session.change({ ...session.draft, internal_title: "Accepted" });
  await expect(session.save()).rejects.toThrow();
  session.change({ ...session.draft, internal_title: "Later" });
  await session.save();
  expect(persist.mock.calls[1][1]).toMatchObject({ version: 3, internal_title: "Later", client_title: "Server edit" });
  expect(session.getSnapshot()).toMatchObject({ dirty: false, document: { version: 4 } });
});

test("expired receipt keeps structural conflicts for an explicit decision", async () => {
  const doc = fixture();
  const remote = { ...doc, version: 3, base_currency: "EUR" };
  const persist = vi.fn<SaveTrip>().mockRejectedValueOnce(new ApiError(0, "NETWORK_ERROR", "Offline"));
  const session = new DraftSession(doc, persist, { get: async () => remote,
    receipt: async () => ({ status: "applied_history_expired", version: 2 }) });
  session.change({ ...session.draft, internal_title: "Accepted" });
  await expect(session.save()).rejects.toThrow();
  session.change({ ...session.draft, base_currency: "USD" });
  await expect(session.save()).rejects.toThrow();
  expect(session.getSnapshot()).toMatchObject({ status: "conflict", dirty: true, draft: { base_currency: "USD" } });
  expect(persist).toHaveBeenCalledTimes(1);
});


test("expired replay response resolves through the receipt before a new PUT", async () => {
  const doc = fixture();
  const saved = { ...doc, version: 2, internal_title: "Accepted" };
  const persist = vi.fn<SaveTrip>().mockRejectedValueOnce(new ApiError(409, "OPERATION_HISTORY_EXPIRED", "Expired", { version: 2 }));
  const get = vi.fn().mockResolvedValue(saved);
  const receipt = vi.fn().mockResolvedValue({ status: "applied_history_expired", version: 2 });
  const session = new DraftSession(doc, persist, { get, receipt });
  session.change({ ...session.draft, internal_title: "Accepted" });
  await session.save();
  expect(receipt).toHaveBeenCalledOnce();
  expect(get).toHaveBeenCalledTimes(2);
  expect(persist).toHaveBeenCalledTimes(1);
  expect(session.getSnapshot()).toMatchObject({ dirty: false, document: { version: 2 } });
});

test("receipt lookup 404 followed by trip 404 hides the draft and does not replay", async () => {
  indexedDBForTest();
  const doc = fixture();
  const persist = vi.fn<SaveTrip>().mockRejectedValueOnce(new ApiError(0, "NETWORK_ERROR", "Offline"));
  const session = await openDraft("owner", doc, persist);
  session.change({ ...session.draft, internal_title: "Keep locally" });
  await expect(session.save()).rejects.toThrow();
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ ...doc, version: 2 }))
    .mockResolvedValueOnce(Response.json({ code: "NOT_FOUND", message: "Not found" }, { status: 404 }))
    .mockResolvedValueOnce(Response.json({ code: "NOT_FOUND", message: "Not found" }, { status: 404 }));
  vi.stubGlobal("fetch", fetcher);
  await expect(session.save()).rejects.toThrow();
  expect(session.getSnapshot()).toMatchObject({ access: "not-found", draft: null });
  expect(persist).toHaveBeenCalledTimes(1);
  closeDrafts();
  const recovered = await openStorage("owner", doc.id);
  expect(recovered.initial?.draft.internal_title).toBe("Keep locally");
  recovered.release();
});


test("expired receipt preserves coupled pricing conflicts for an explicit choice", async () => {
  const doc = { ...fixture(), pricing_mode: "markup" as const, pricing_percent: "10" };
  const remote = { ...doc, version: 3, pricing_percent: "20" };
  const persist = vi.fn<SaveTrip>().mockRejectedValueOnce(new ApiError(0, "NETWORK_ERROR", "Offline"));
  const session = new DraftSession(doc, persist, { get: async () => remote,
    receipt: async () => ({ status: "applied_history_expired", version: 2 }) });
  session.change({ ...session.draft, internal_title: "Accepted" });
  await expect(session.save()).rejects.toThrow();
  session.change({ ...session.draft, pricing_mode: "target_margin", pricing_percent: "30" });
  await expect(session.save()).rejects.toThrow();
  expect(session.getSnapshot()).toMatchObject({ status: "conflict", dirty: true, draft: { pricing_mode: "target_margin", pricing_percent: "30" } });
  expect(persist).toHaveBeenCalledTimes(1);
});

test("access denial after an expired receipt hides the draft and blocks replay", async () => {
  const doc = fixture();
  const persist = vi.fn<SaveTrip>().mockRejectedValueOnce(new ApiError(0, "NETWORK_ERROR", "Offline"));
  const get = vi.fn().mockResolvedValueOnce({ ...doc, version: 2 }).mockRejectedValueOnce(new ApiError(403, "FORBIDDEN", "Denied"));
  const session = new DraftSession(doc, persist, { get, receipt: async () => ({ status: "applied_history_expired", version: 2 }) });
  session.change({ ...session.draft, internal_title: "Local" });
  await expect(session.save()).rejects.toThrow();
  await expect(session.save()).rejects.toThrow();
  expect(session.getSnapshot()).toMatchObject({ access: "forbidden", draft: null, document: null });
  expect(persist).toHaveBeenCalledTimes(1);
});


test("expired receipt with no later edits keeps newer shortened server dates without another PUT", async () => {
  const days = ["2028-05-01", "2028-05-02", "2028-05-03"].map(emptyDay);
  const doc = { ...fixture(), start_date: days[0].date, end_date: days[2].date, days };
  const remote = { ...doc, version: 3, internal_title: "Accepted", end_date: days[1].date, days: days.slice(0, 2) };
  const persist = vi.fn<SaveTrip>().mockRejectedValueOnce(new ApiError(0, "NETWORK_ERROR", "Offline"));
  const session = new DraftSession(doc, persist, { get: async () => remote,
    receipt: async () => ({ status: "applied_history_expired", version: 2 }) });
  session.change({ ...session.draft, internal_title: "Accepted" });
  await expect(session.save()).rejects.toThrow();
  await session.save();
  expect(persist).toHaveBeenCalledTimes(1);
  expect(session.getSnapshot()).toMatchObject({ dirty: false, draft: { end_date: days[1].date, days: days.slice(0, 2) } });
});
