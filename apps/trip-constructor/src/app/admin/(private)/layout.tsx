import { requireAdmin } from "@/lib/server-auth";
import { LogoutButton } from "@/components/logout-button";
import { AdminNavigation } from "@/components/admin-navigation";
import { DocumentScrollbar } from "@/components/document-scrollbar";
import { TripProvider } from "@/components/trips/ui";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await requireAdmin();
  return <div className="admin-shell flex min-h-dvh">
    <AdminNavigation /><DocumentScrollbar />
    <div className="min-w-0 flex-1"><header className="flex flex-wrap items-center justify-between gap-4 border-b border-line px-6 py-3 lg:px-10">
      <span className="text-sm text-muted">Кабинет команды</span><div className="flex min-w-0 items-center gap-4"><span className="max-w-40 truncate text-sm">{user.login}</span><LogoutButton userId={user.id} /></div>
    </header><main className="admin-main"><TripProvider key={user.id} userId={user.id}>{children}</TripProvider></main></div>
  </div>;
}
