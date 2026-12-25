"use client";
import { useState } from "react";
import { closeDrafts, hasUnsafeDrafts } from "@/lib/draft-session";
import { LogOut } from "lucide-react";
import { authApi } from "@/lib/api";

export function LogoutButton({ userId }: { userId: string }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function logout() {
    if (hasUnsafeDrafts(userId) && !window.confirm("Не все изменения записаны на устройство. При выходе они могут пропасть. Всё равно выйти?")) return;
    setPending(true); setError("");
    try { await authApi.logout(); closeDrafts(); window.dispatchEvent(new Event("constructor-drafts-closed")); }
    catch { setError("Не удалось выйти. Попробуйте ещё раз."); }
    finally { setPending(false); }
  }
  return <div><button data-leave-editor onClick={logout} disabled={pending} className="flex min-h-11 items-center gap-2 rounded px-3 text-sm">
    <LogOut size={16} aria-hidden />{pending ? "Выходим…" : "Выйти"}
  </button>{error && <p role="alert" className="max-w-60 text-sm text-red-800">{error}</p>}</div>;
}
