"use client";

import { ChevronDown, Laptop, Monitor, Smartphone, Tablet } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import s from "./device-preview.module.css";

const devices = [
  { title: "Компьютер", icon: Monitor, width: 1920, height: 1080 },
  { title: "Ноутбук", icon: Laptop, width: 1366, height: 768 },
  { title: "Планшет", icon: Tablet, width: 768, height: 1024 },
  { title: "Телефон", icon: Smartphone, width: 390, height: 844 },
];

const sections = [
  ["formats", "Travel Design"],
  ["plans", "Тарифы"],
  ["other-services", "Consult и Support"],
  ["field-notes", "Наши поездки"],
  ["point-of-view", "Наш подход"],
] as const;
const editions = ["Твой выбор", "Карточки и маршруты", "Фото и штампы"];

function applyEdition(doc: Document, id: string, version: number) {
  const section = doc.getElementById(id);
  if (!section) return;
  section.dataset.revision = String(version);
  if (id === "formats" || id === "other-services") {
    section.dataset.edition = version === 3 ? "4" : "2";
  } else if (id === "plans") {
    section.dataset.edition = version === 1 ? "2" : "4";
  }
}

function showSection(doc: Document, id: string) {
  if (id === "header" || id === "hero") {
    doc.defaultView?.scrollTo({ top: 0, behavior: "instant" });
    return;
  }
  doc.getElementById(id)?.scrollIntoView({ block: "start", behavior: "instant" });
}

export function DevicePreview() {
  const [device, setDevice] = useState(devices[0]);
  const [menu, setMenu] = useState<"devices" | "variants" | null>(null);
  const [choices, setChoices] = useState<Record<string, number>>({});
  const [space, setSpace] = useState({ width: 0, height: 0 });
  const stage = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const toolbar = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLButtonElement>(null);
  const Icon = device.icon;
  const scale = space.width ? Math.min(1, space.width / device.width, space.height / device.height) : 1;

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      setSpace({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(stage.current!);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!menu) return;
    function close() { setMenu(null); }
    function outside(event: PointerEvent) {
      if (!toolbar.current?.contains(event.target as Node)) close();
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        close();
        picker.current?.focus();
      }
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", onKey);
    window.addEventListener("blur", close);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("blur", close);
    };
  }, [menu]);

  function resize(next: typeof device) {
    const doc = frame.current?.contentDocument;
    const target = doc?.elementFromPoint(device.width / 2, device.height * .36)
      ?.closest("[data-country], section[id], footer");
    setDevice(next);
    setMenu(null);
    picker.current?.focus();
    if (doc && target?.id) requestAnimationFrame(() => showSection(doc, target.id));
  }

  function select(id: string, version?: number) {
    const doc = frame.current?.contentDocument;
    if (!doc) return;
    const visible = doc.elementFromPoint(device.width / 2, device.height * .4)?.closest("[data-country],section[id], footer");
    if (version) {
      const updates = id === "all" ? sections : sections.filter(([key]) => key === id);
      const next = { ...choices };
      for (const [key] of updates) {
        next[key] = version;
        applyEdition(doc, key, version);
      }
      setChoices(next);
    }
    if (id === "all" && visible?.id) showSection(doc, visible.id);
    else if (id === "field-notes" && version && visible?.hasAttribute("data-country")) showSection(doc, visible.id);
    else if (id !== "all") showSection(doc, id);
    setMenu(null);
  }

  return <div className={s.canvas}>
    <div ref={stage} className={s.stage}>
      <div className={s.screen} style={{ width: device.width * scale, height: device.height * scale }}>
        <iframe ref={frame} title="Главная Travel Club" src="/test_4/frame" width={device.width} height={device.height}
          onLoad={() => {
            const doc = frame.current?.contentDocument;
            if (doc) for (const [id, version] of Object.entries(choices)) {
              applyEdition(doc, id, version);
            }
          }}
          style={{ transform: `scale(${scale})` }} />
      </div>
    </div>
    <div className={s.tools} ref={toolbar}>
      <div className={s.bar}>
        <button className={s.trigger} ref={picker} aria-expanded={menu === "devices"}
          onClick={() => setMenu(menu === "devices" ? null : "devices")}>
          <Icon aria-hidden />{device.title}<ChevronDown aria-hidden />
        </button>
        <button className={s.toggle} aria-expanded={menu === "variants"} onClick={() => setMenu(menu === "variants" ? null : "variants")}>Варианты</button>
        {menu === "devices" && <div role="group" aria-label="Устройства" className={s.devices}>
          {devices.map(preset => <button key={preset.title} aria-pressed={preset === device} onClick={() => resize(preset)}>
            <preset.icon aria-hidden />{preset.title}<small>{preset.width} × {preset.height}</small>
          </button>)}
        </div>}
      </div>
      <aside className={s.rail} data-open={menu === "variants"} aria-label="Оформление разделов">
        <h2>Варианты</h2>
        <ol>{editions.map(title => <li key={title}>{title}</li>)}</ol>
        {[[ "all", "Все разделы" ], ...sections].map(([id, label]) =>
          <div className={s.group} role="group" aria-label={label} key={id}>
            {id === "all" ? <strong>{label}</strong> : <button className={s.jump} onClick={() => select(id)}>{label}</button>}
            <div className={s.choices}>
              {editions.map((title, index) => {
                const value = index + 1;
                const active = id === "all" ? sections.every(([key]) => (choices[key] ?? 1) === value) : (choices[id] ?? 1) === value;
                return <button aria-pressed={active} aria-label={title} title={title} key={title} onClick={() => select(id, value)}>{value}</button>;
              })}
            </div>
          </div>
        )}
      </aside>
    </div>
  </div>;
}
