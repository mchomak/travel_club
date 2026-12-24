import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { parseImport, serialize } from "../model";

export const runtime = "nodejs";
const noCache = { "Cache-Control": "no-store" };

function draftId(request: Request) {
  const host = request.headers.get("host") ?? "";
  const origin = request.headers.get("origin");
  if (process.env.NODE_ENV !== "development" ||
      !/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host) ||
      (request.method === "PUT" && origin !== `http://${host}`)) return null;
  const id = request.headers.get("x-trip-prototype-draft");
  return id && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id) ? id : null;
}

function withDrafts<T>(operation: (database: DatabaseSync) => T): T {
  const workspace = createHash("sha256").update(process.cwd()).digest("hex").slice(0, 12);
  const directory = join(tmpdir(), `travel-club-prototype-${workspace}`);
  mkdirSync(directory, { recursive: true });
  const database = new DatabaseSync(join(directory, "drafts.sqlite"));
  try {
    database.exec("CREATE TABLE IF NOT EXISTS drafts (id TEXT PRIMARY KEY, document TEXT NOT NULL)");
    return operation(database);
  } finally {
    database.close();
  }
}

export function GET(request: Request) {
  const id = draftId(request);
  if (!id) return new Response(null, { status: 404, headers: noCache });
  const result = withDrafts(db => db.prepare("SELECT document FROM drafts WHERE id = ?").get(id));
  if (typeof result?.document !== "string") return new Response(null, { status: 404, headers: noCache });
  return new Response(result.document, { headers: { ...noCache, "Content-Type": "application/json" } });
}

export async function PUT(request: Request) {
  const id = draftId(request);
  if (!id) return new Response(null, { status: 404, headers: noCache });
  let document: string;
  try {
    document = serialize(parseImport(await request.text()));
  } catch {
    return new Response(null, { status: 400, headers: noCache });
  }
  withDrafts(db => db.prepare(
    "INSERT INTO drafts (id, document) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET document = excluded.document",
  ).run(id, document));
  return new Response(null, { status: 204, headers: noCache });
}
