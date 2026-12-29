import { useEffect, useRef, useState, type ReactNode } from "react";
import { Ellipsis } from "lucide-react";
import styles from "./workspace.module.css";

export function CommandMenu({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    function key(event: KeyboardEvent) {
      if (event.key === "Escape") { event.preventDefault(); setOpen(false); trigger.current?.focus(); }
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", key); };
  }, [open]);
  return <div ref={root} className={styles.commandMenu}>
    <button ref={trigger} type="button" aria-label="Команды поездки" aria-expanded={open} onClick={() => setOpen(value => !value)}><Ellipsis size={20} aria-hidden />Команды</button>
    {open && <div className={styles.commandPopup} onClick={event => {
      if ((event.target as HTMLElement).closest("button:not(:disabled)")) { setOpen(false); trigger.current?.focus(); }
    }}>{children}</div>}
  </div>;
}
