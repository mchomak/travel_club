"use client";

import { useEffect, useRef, useState } from "react";
import { ExternalLink, RotateCw, Tablet } from "lucide-react";
import s from "./prototype.module.css";

const presets = [
  { title: "iPad 11″ · горизонтально", width: 1180, height: 820 },
  { title: "iPad 11″ · вертикально", width: 820, height: 1180 },
  { title: "iPad Pro 11″ · горизонтально", width: 1194, height: 834 },
  { title: "Компактный планшет", width: 1024, height: 768 },
  { title: "Desktop", width: 1440, height: 900 },
];

export function DevicePreview() {
  const [index, setIndex] = useState(0);
  const [rotated, setRotated] = useState(false);
  const [fit, setFit] = useState(true);
  const [space, setSpace] = useState({ width: 0, height: 0 });
  const surface = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = surface.current!;
    const observer = new ResizeObserver(([entry]) => setSpace({ width: entry.contentRect.width, height: entry.contentRect.height }));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const preset = presets[index];
  const width = rotated ? preset.height : preset.width;
  const height = rotated ? preset.width : preset.height;
  const scale = fit && space.width ? Math.max(.1, Math.min(1, space.width / width, space.height / height)) : 1;
  return <main className={s.device}>
    <header className={s.deviceBar}>
      <div className={s.deviceTitle}><Tablet size={20} /><strong>Предпросмотр устройства</strong></div>
      <div className={s.deviceSelect}>
        <select aria-label="Устройство" value={index} onChange={event => { setIndex(Number(event.target.value)); setRotated(false); }}>
          {presets.map((item, i) => <option key={item.title} value={i}>{item.title}</option>)}
        </select>
      </div>
      <button className={s.button} onClick={() => setRotated(!rotated)} title="Повернуть экран"><RotateCw size={17} /> Повернуть</button>
      <button className={s.button} aria-pressed={fit} onClick={() => setFit(!fit)}>{fit ? "Вписано · " + Math.round(scale * 100) + "%" : "Масштаб 100%"}</button>
      <span className={s.deviceSize} aria-live="polite">{width} × {height} CSS px</span>
      <a className={s.button} href="?workspace=1" target="_blank" rel="noreferrer"><ExternalLink size={16} /> Без рамки</a>
    </header>
    <div className={s.deviceSurface} ref={surface}>
      <div className={s.deviceFrame} style={{ width: width * scale, height: height * scale }}>
        <iframe title="Конструктор поездки" src="?workspace=1" width={width} height={height}
          style={{ width, height, transform: "scale(" + scale + ")" }} />
      </div>
    </div>
  </main>;
}
