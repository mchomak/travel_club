import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { clearStored, deleteSyncedDrafts, listDrafts, openStorage, quickDrafts, setPinned, type StoredDraft } from "./draft-storage";
import { calculateTrip } from "./pricing";
import { newTrip } from "./trip-ui";

beforeEach(() => {
  vi.stubGlobal("indexedDB", new IDBFactory());
  vi.stubGlobal("IDBKeyRange", IDBKeyRange);
});
afterEach(() => { vi.unstubAllGlobals(); });

function record(id: string, revision = 1): StoredDraft {
  const draft = { ...newTrip(), internal_title: id, items: [], days: [], rates: [] };
  const document = { ...draft, id, version: 1, created_by: "user", created_at: "", updated_at: "", calculation: calculateTrip(draft) };
  return { document, draft, revision, forms: {}, dirty: false, pending: null };
}

test("base, applied draft, pending operation and unapplied forms round-trip in one user scope", async () => {
  const storage = await openStorage("a", "trip");
  const data = record("trip");
  data.dirty = true;
  data.pending = { id: crypto.randomUUID(), input: { ...data.draft, version: 1 }, confirm: false };
  data.forms = { note: { text: "Не готово", token: "excluded", file: new Blob() } };
  data.draft.internal_title = "Локально";
  await storage.write(data);
  storage.release();
  const restored = await openStorage("a", "trip");
  expect(restored.initial).toEqual({ ...data, forms: { note: { text: "Не готово" } } });
  expect((await openStorage("b", "trip")).initial).toBeUndefined();
  expect(await listDrafts("a")).toMatchObject([{ id: "trip", pending: true }]);
  restored.release();
});

test("clearing an account or trip cannot delete another account or revive an old tab", async () => {
  const a = await openStorage("a", "trip");
  await a.write(record("trip"));
  const b = await openStorage("b", "trip");
  await b.write(record("trip"));
  await clearStored("a", "trip");
  await expect(a.write(record("trip", 2))).rejects.toThrow();
  expect(await listDrafts("a")).toEqual([]);
  expect(await listDrafts("b")).toHaveLength(1);
  await clearStored("b");
  expect(await listDrafts("b")).toEqual([]);
  a.release(); b.release();
});

test("fast access has the last ten plus pinned without evicting older records", async () => {
  for (let i = 0; i < 12; i++) {
    const id = String(i);
    const storage = await openStorage("a", id, i + 1);
    await storage.write(record(id));
    storage.release();
  }
  await setPinned("a", "0", true);
  const list = await listDrafts("a");
  expect(list).toHaveLength(12);
  expect(quickDrafts(list).map(t => t.id)).toEqual(["0", "11", "10", "9", "8", "7", "6", "5", "4", "3", "2"]);
  await setPinned("a", "0", false);
  expect(quickDrafts(await listDrafts("a"))).toHaveLength(10);
});


test("rapid writes are ordered and stale writers in two tabs cannot overwrite one another", async () => {
  const a = await openStorage("a", "trip");
  await Promise.all([a.write(record("trip")), a.write(record("trip", 2)), a.write(record("trip", 3))]);
  const b = await openStorage("a", "trip");
  expect(b.initial?.revision).toBe(3);
  const one = record("trip", 4), two = record("trip", 4);
  one.dirty = true;
  one.draft.internal_title = "First";
  two.draft.internal_title = "Second";
  await Promise.all([a.write(one), b.write(two)]);
  a.release(); b.release();
  await deleteSyncedDrafts("a", "trip");
  const recovered = await openStorage("a", "trip");
  expect(recovered.initial?.draft.internal_title).toBe("First");
  recovered.release();
});

test("corrupt stored document is rejected without replacing the branch", async () => {
  const storage = await openStorage("owner", "trip");
  await storage.write(record("wrong-trip"));
  storage.release();
  await expect(openStorage("owner", "trip")).rejects.toThrow();
  expect(await listDrafts("owner")).toHaveLength(1);
  const other = await openStorage("other", "trip");
  expect(other.initial).toBeUndefined();
  other.release();
});

test("rejects an incomplete stored draft without overwriting it", async () => {
  const storage = await openStorage("owner", "trip");
  const data = record("trip");
  delete (data.draft as Partial<typeof data.draft>).rates;
  data.dirty = true;
  await storage.write(data);
  storage.release();
  await expect(openStorage("owner", "trip")).rejects.toThrow();
  expect(await listDrafts("owner")).toHaveLength(1);
});

test("rejects a saved day without its required date", async () => {
  const storage = await openStorage("owner", "trip");
  const data = record("trip");
  data.draft.days = [{ id: "day" } as typeof data.draft.days[number]];
  await storage.write(data);
  storage.release();
  await expect(openStorage("owner", "trip")).rejects.toThrow();
  expect(await listDrafts("owner")).toHaveLength(1);
});

test("rejects malformed saved map places without discarding the branch", async () => {
  const storage = await openStorage("owner", "trip");
  const data = record("trip");
  data.draft.days = [{ id: "day", date: "2027-01-01", map_start: {} } as typeof data.draft.days[number]];
  await storage.write(data);
  storage.release();
  await expect(openStorage("owner", "trip")).rejects.toThrow();
  expect(await listDrafts("owner")).toHaveLength(1);
});
