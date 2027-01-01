import { useLayoutEffect, useRef } from "react";
import styles from "./workspace.module.css";

export function SelectionIndicator({ selected, items }: { selected: string; items?: readonly unknown[] }) {
  const indicator = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const highlight = indicator.current;
    const container = highlight?.parentElement;
    if (!container || !highlight) return;

    const update = () => {
      const active = container.querySelector<HTMLButtonElement>('button[aria-pressed="true"]');
      if (!active) {
        delete highlight.dataset.visible;
        return;
      }
      const bounds = container.getBoundingClientRect();
      const button = active.getBoundingClientRect();
      highlight.style.transform = `translateX(${button.left - bounds.left + container.scrollLeft}px)`;
      highlight.style.width = `${button.width}px`;
      highlight.dataset.visible = "true";
    };

    update();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(container);
    container.querySelectorAll("button").forEach(button => observer.observe(button));
    return () => observer.disconnect();
  }, [selected, items]);

  return <span ref={indicator} className={styles.selectionIndicator} aria-hidden />;
}
