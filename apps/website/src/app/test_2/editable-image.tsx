"use client";

import Image from "next/image";
import { useState } from "react";
import { EditorialSymbol } from "@/components/website-home/editorial-symbol";
import { useImageEditor } from "./image-editor";
import { photoSlots } from "@/components/website-home/photo-slots";
import s from "@/components/website-home/image-editor.module.css";

type EditableImageProps = {
  slotId: string;
  className?: string;
  sizes?: string;
  preload?: boolean;
  decorative?: boolean;
  background?: boolean;
  source?: { src: string; alt: string; position?: string };
};

export function EditableImage({ slotId, className, sizes = "100vw", preload = false, decorative = false, background = false, source }: EditableImageProps) {
  const [editShown, setEditShown] = useState(false);
  const slot = { ...photoSlots[slotId], ...source };
  const editor = useImageEditor();
  if (!photoSlots[slotId]) throw new Error(`Unknown photo slot: ${slotId}`);
  const replacement = editor.photos[slotId];
  // Serve local photo assets directly; Next Image still provides native lazy loading and layout.
  return <div
    className={`${s.frame} ${className ?? ""}`}
    data-edit-open={editShown}
    style={background ? undefined : { aspectRatio: slot.aspectRatio, height: "auto" }}
    data-photo-slot={slotId}
    data-photo-ratio={slot.aspectRatio}
    onContextMenu={event => {
      event.preventDefault();
      editor.openMenu(slotId, event.clientX, event.clientY, event.currentTarget.querySelector("button")!);
    }}
  >
    <Image key={replacement ?? slot.src} src={replacement ?? slot.src} alt={decorative ? "" : slot.alt} fill sizes={sizes} preload={preload} unoptimized draggable={false} style={{ objectFit: "cover", objectPosition: replacement ? "center" : slot.position }} />
    <button type="button" className={s.imageTrigger} aria-label={editShown ? `Скрыть кнопку редактирования: ${slot.alt}` : `Показать кнопку редактирования: ${slot.alt}`} aria-pressed={editShown} onClick={() => setEditShown(shown => !shown)} />
    <button type="button" className={s.editButton} aria-label={`Редактировать фото: ${slot.alt}`} onClick={event => {
      const box = event.currentTarget.getBoundingClientRect();
      editor.openMenu(slotId, box.right, box.bottom, event.currentTarget);
    }}>Фото <EditorialSymbol name="onward" /></button>
  </div>;
}
