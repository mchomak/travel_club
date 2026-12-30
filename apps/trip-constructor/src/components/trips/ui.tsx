"use client";
import { Children, cloneElement, createContext, isValidElement, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { X, AlertCircle, LoaderCircle } from "lucide-react";
import { BrandDate, BrandSelect } from "./brand-fields";
import { subscribeDraftNotices } from "@/lib/draft-session";

const TripAccount = createContext<string | undefined>(undefined);
export const useTripAccount = () => useContext(TripAccount);

export function TripProvider({ children, userId }: { children: ReactNode; userId?: string }) {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } }));
  const [closed, setClosed] = useState(false);
  useEffect(() => {
    if (!userId) return;
    subscribeDraftNotices();
    const close = () => {
      client.clear();
      setClosed(true);
      window.location.replace("/admin/login");
    };
    const cleared = (event: Event) => {
      const detail = (event as CustomEvent<{ userId: string; tripId?: string }>).detail;
      if (detail.userId !== userId) return;
      if (detail.tripId) client.removeQueries({ queryKey: ["editor", userId, detail.tripId] });
      else client.removeQueries({ queryKey: ["editor", userId] });
      if (window.location.pathname.startsWith(`/admin/trips/${detail.tripId ?? ""}`)) window.location.reload();
      else void client.invalidateQueries({ queryKey: ["recent", userId] });
    };
    const login = (event: Event) => {
      if ((event as CustomEvent<{ userId: string }>).detail.userId !== userId) close();
    };
    window.addEventListener("constructor-drafts-login", login);
    window.addEventListener("constructor-drafts-closed", close);
    window.addEventListener("constructor-drafts-cleared", cleared);
    return () => {
      window.removeEventListener("constructor-drafts-login", login);
      window.removeEventListener("constructor-drafts-closed", close);
      window.removeEventListener("constructor-drafts-cleared", cleared);
    };
  }, [client, userId]);
  return closed ? null : <TripAccount.Provider value={userId}><QueryClientProvider client={client}>{children}</QueryClientProvider></TripAccount.Provider>;
}
export const CompactFieldHints = createContext(false);
export function Field({ label, hint, error, children, wide }: { label: string; hint?: string; error?: string; children: ReactNode; wide?: boolean }) {
  const id = useId();
  const compactHints = useContext(CompactFieldHints);
  const described = [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(" ") || undefined;
  return <div className={`field${wide ? " field-wide" : ""}`}><label htmlFor={id} className="field-label">{label}</label>{Children.map(children, child => isValidElement<{ id?: string; "aria-describedby"?: string; "aria-invalid"?: boolean }>(child) && (["input", "select", "textarea"].includes(String(child.type)) || child.type === BrandDate || child.type === BrandSelect) ? cloneElement(child, { id, "aria-describedby": described, "aria-invalid": !!error }) : child)}{hint && (compactHints ? <details className="field-help"><summary>Подсказка</summary><span id={`${id}-hint`} className="field-hint">{hint}</span></details> : <span id={`${id}-hint`} className="field-hint">{hint}</span>)}{error && <span id={`${id}-error`} className="field-error" role="alert">{error}</span>}</div>;
}
export function Modal({ title, description, open = true, variant = "dialog", onClose, onRequestClose, children, headerExtra }: { title: string; description?: string; open?: boolean; variant?: "dialog" | "panel"; onClose: () => void; onRequestClose?: () => boolean; children: ReactNode; headerExtra?: ReactNode }) {
  const [returnFocus] = useState(() => typeof document === "undefined" ? null : document.activeElement as HTMLElement | null);
  const [exiting, setExiting] = useState(false);
  const closing = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const previousOpen = useRef(open);
  const requestClose = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    if (variant === "panel") {
      setExiting(true);
      timer.current = setTimeout(onClose, 220);
    } else onClose();
  }, [onClose, variant]);
  const dismiss = () => {
    if (closing.current || onRequestClose?.() === false) return;
    requestClose();
  };
  useEffect(() => {
    if (previousOpen.current && !open) requestClose();
    else if (!previousOpen.current && open && closing.current) {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      closing.current = false;
      setExiting(false);
    }
    previousOpen.current = open;
  }, [open, requestClose]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  return <Dialog.Root open={open && !exiting} onOpenChange={value => { if (!value) dismiss(); }}><Dialog.Portal forceMount={variant === "panel" ? true : undefined}><Dialog.Overlay forceMount={variant === "panel" ? true : undefined} className="modal-overlay" onClick={event => { if (event.target === event.currentTarget) dismiss(); }} /><Dialog.Content forceMount={variant === "panel" ? true : undefined} className={`modal-content${variant === "panel" ? " modal-panel" : ""}`} aria-describedby={undefined} onOpenAutoFocus={event => { if ((event.currentTarget as HTMLElement | null)?.querySelector("[data-editor-initial-focus]")) event.preventDefault(); }} onEscapeKeyDown={event => { if (document.querySelector("[data-brand-popup]")) event.preventDefault(); }} onCloseAutoFocus={e => { e.preventDefault(); returnFocus?.focus(); }} onInteractOutside={e => e.preventDefault()}><header className="modal-header"><div><Dialog.Title className="text-2xl font-semibold">{title}</Dialog.Title>{description && <Dialog.Description className="mt-2 text-sm text-muted">{description}</Dialog.Description>}</div><Dialog.Close className="icon-button" aria-label="Закрыть"><X size={20} /></Dialog.Close>{headerExtra}</header>{children}</Dialog.Content></Dialog.Portal></Dialog.Root>;
}
export function Confirm({ title, children, action, onConfirm, onClose, busy = false }: { title: string; children: ReactNode; action: string; onConfirm: () => void; onClose: () => void; busy?: boolean }) {
  return <Modal title={title} onClose={onClose}><div className="modal-body"><div className="text-muted">{children}</div><div className="form-actions"><button className="secondary-button" onClick={onClose} disabled={busy}>Отмена</button><button className="danger-button" onClick={onConfirm} disabled={busy}>{action}</button></div></div></Modal>;
}
export function ErrorNotice({ error, retry }: { error: unknown; retry?: () => void }) { return <div role="alert" className="error-notice"><AlertCircle size={20} aria-hidden /><div><p>{error instanceof Error ? error.message : "Не удалось загрузить данные. Попробуйте ещё раз."}</p>{retry && <button className="text-link mt-2" onClick={retry}>Повторить</button>}</div></div>; }
export function Loading({ children = "Загружаем поездку…" }: { children?: ReactNode }) { return <div role="status" className="flex items-center gap-3 py-12 text-muted"><LoaderCircle size={20} className="motion-safe:animate-spin" aria-hidden />{children}</div>; }
