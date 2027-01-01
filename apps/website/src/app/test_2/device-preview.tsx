"use client";

import { ChevronDown, Laptop, Monitor, Scan, Smartphone, Tablet } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import styles from "./device-preview.module.css";

const devices = {
  native: { label: "Мой экран", icon: Scan, size: null },
  desktop: { label: "Компьютер", icon: Monitor, size: { width: 1920, height: 1080 } },
  laptop: { label: "Ноутбук", icon: Laptop, size: { width: 1366, height: 768 } },
  tablet: { label: "Планшет", icon: Tablet, size: { width: 768, height: 1024 } },
  phone: { label: "Телефон", icon: Smartphone, size: { width: 390, height: 844 } },
} as const;

type Device = keyof typeof devices;

export function DevicePreview() {
  const [device, setDevice] = useState<Device>("native");
  const [open, setOpen] = useState(false);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const canvas = useRef<HTMLDivElement>(null);
  const toolbar = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const { label, icon: CurrentIcon, size } = devices[device];
  const scale = size && viewport.width
    ? Math.max(.05, Math.min(1, (viewport.width - 24) / size.width, (viewport.height - 70) / size.height))
    : 1;

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      setViewport({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!open) return;

    const dismissOutside = (event: PointerEvent) => {
      if (!toolbar.current?.contains(event.target as Node)) setOpen(false);
    };
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      trigger.current?.focus();
    };
    const dismissOnBlur = () => setOpen(false);

    document.addEventListener("pointerdown", dismissOutside);
    document.addEventListener("keydown", dismissOnEscape);
    window.addEventListener("blur", dismissOnBlur);
    return () => {
      document.removeEventListener("pointerdown", dismissOutside);
      document.removeEventListener("keydown", dismissOnEscape);
      window.removeEventListener("blur", dismissOnBlur);
    };
  }, [open]);

  return <div ref={canvas} className={styles.canvas} data-device={device}>
    <div ref={toolbar} className={styles.tools}>
      <button ref={trigger} type="button" className={styles.trigger} aria-expanded={open}
        aria-controls="preview-devices" aria-label={`Устройства: ${label}`} onClick={() => setOpen(value => !value)}>
        <CurrentIcon aria-hidden="true" />
        {size ? label : "Устройства"}
        <ChevronDown className={styles.chevron} aria-hidden="true" />
      </button>
      <div id="preview-devices" className={styles.panel} hidden={!open} role="group" aria-label="Размер предпросмотра">
        {(Object.entries(devices) as [Device, (typeof devices)[Device]][]).map(([key, preset]) =>
          <button type="button" key={key} aria-pressed={key === device} onClick={() => {
            setDevice(key);
            setOpen(false);
            trigger.current?.focus();
          }}>
            <preset.icon aria-hidden="true" />{preset.label}
            {preset.size && <small>{preset.size.width} × {preset.size.height}</small>}
          </button>
        )}
      </div>
    </div>
    <div className={styles.screen} style={size ? { width: size.width * scale, height: size.height * scale } : undefined}>
      <iframe title="Главная Travel Club" src="/test_2/frame"
        style={size ? { width: size.width, height: size.height, transform: `scale(${scale})` } : undefined} />
    </div>
  </div>;
}
