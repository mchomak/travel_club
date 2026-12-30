"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import styles from "./document-scrollbar.module.css";

/** Accessible overlay for the document's native scrolling, without reserving layout width. */
export function DocumentScrollbar() {
  const track = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pointer: number; y: number; scroll: number } | null>(null);
  const [size, setSize] = useState({ height: 0, thumb: 0, max: 0, scroll: 0 });
  useEffect(() => {
    const root = document.documentElement;
    const oldId = root.id;
    if (!oldId) root.id = "constructor-document-scroll";
    root.classList.add("constructor-overlay-scrollbar");
    const update = () => {
      const height = root.clientHeight, max = Math.max(0, root.scrollHeight - height);
      const next = { height, max, thumb: max ? Math.min(height, Math.max(32, height * height / root.scrollHeight)) : 0, scroll: window.scrollY };
      setSize(previous => Object.keys(next).every(key => next[key as keyof typeof next] === previous[key as keyof typeof next]) ? previous : next);
    };
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    observer?.observe(document.body); observer?.observe(root);
    const mutation = new MutationObserver(update);
    mutation.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["hidden", "open"] });
    window.addEventListener("scroll", update, { passive: true }); window.addEventListener("resize", update); update();
    return () => { root.classList.remove("constructor-overlay-scrollbar"); if (!oldId) root.removeAttribute("id"); observer?.disconnect(); mutation.disconnect(); window.removeEventListener("scroll", update); window.removeEventListener("resize", update); };
  }, []);
  useEffect(() => {
    const element = track.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => { event.preventDefault(); window.scrollBy(0, event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? size.height : 1)); };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, [size.height, size.max]);
  const pointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || size.height <= size.thumb) return;
    event.preventDefault();
    if (event.target === event.currentTarget) window.scrollTo(0, (event.clientY - event.currentTarget.getBoundingClientRect().top - size.thumb / 2) / (size.height - size.thumb) * size.max);
    drag.current = { pointer: event.pointerId, y: event.clientY, scroll: window.scrollY };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const keyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const distance = event.key === "ArrowDown" ? 40 : event.key === "ArrowUp" ? -40 : event.key === "PageDown" ? size.height : event.key === "PageUp" ? -size.height : 0;
    if (distance) { event.preventDefault(); window.scrollBy(0, distance); }
    else if (event.key === "Home" || event.key === "End") { event.preventDefault(); window.scrollTo(0, event.key === "Home" ? 0 : size.max); }
  };
  return size.max > 0 ? <div ref={track} className={styles.track} role="scrollbar" aria-label="Прокрутка страницы" aria-controls={typeof document === "undefined" ? "constructor-document-scroll" : document.documentElement.id} aria-orientation="vertical" aria-valuemin={0} aria-valuemax={Math.round(size.max)} aria-valuenow={Math.round(size.scroll)} tabIndex={0} onPointerDown={pointerDown} onPointerMove={event => { if (drag.current?.pointer === event.pointerId && size.height > size.thumb) window.scrollTo(0, drag.current.scroll + (event.clientY - drag.current.y) / (size.height - size.thumb) * size.max); }} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} onKeyDown={keyDown}><span className={styles.thumb} style={{ height: size.thumb, transform: `translateY(${size.scroll / size.max * (size.height - size.thumb)}px)` }} /></div> : null;
}
