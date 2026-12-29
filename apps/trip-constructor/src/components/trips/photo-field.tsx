import { BrandSelect } from "./brand-fields";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import photos from "@shared/trip-photos.json";
import { Field } from "./ui";
import { preparePhoto } from "./prepare-photo";

const catalog = Object.entries(photos);
const uploadId = /^upload-[0-9a-f]{32}$/;

export function PhotoField({ label, name, value, onChange, tripId, onBusyChange }: {
  label: string; name?: string; value?: string | null; onChange: (id: string | null) => void;
  tripId?: string; onBusyChange?: (busy: boolean) => void;
}) {
  const photo = catalog.find(([id]) => id === value)?.[1];
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const sequence = useRef(0);
  const request = useRef<AbortController | null>(null);
  const objectUrl = useRef<string | null>(null);
  const busyCallback = useRef(onBusyChange);
  useEffect(() => { busyCallback.current = onBusyChange; }, [onBusyChange]);
  const clearPreview = () => {
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
    objectUrl.current = null;
    setPreview(null);
  };
  const cancel = () => {
    sequence.current++;
    request.current?.abort();
    request.current = null;
    clearPreview();
    setBusy(false);
    busyCallback.current?.(false);
  };
  useEffect(() => () => {
    sequence.current++;
    request.current?.abort();
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
    busyCallback.current?.(false);
  }, [tripId]);
  const uploaded = !!tripId && !!value && uploadId.test(value);
  const website = process.env.NEXT_PUBLIC_WEBSITE_URL;
  return <><Field label={label} wide>
    <BrandSelect name={name} value={value ?? ""} onChange={event => {
      cancel(); setError(""); onChange(event.target.value || null);
    }}>
      <option value="">Без фотографии</option>
      {uploaded && <option value={value!}>Своя фотография</option>}
      {catalog.map(([id, entry]) => <option key={id} value={id}>{entry.alt}</option>)}
    </BrandSelect>
    {preview ? <Image src={preview} alt="Предпросмотр фотографии" width={280} height={160} unoptimized className="h-32 w-56 rounded object-cover" /> : <>
      {photo && <figure>
        <Image src={website ? new URL(photo.src, website).href : photo.src} alt={photo.alt}
          width={280} height={160} unoptimized className="h-32 w-56 rounded object-cover" />
        <figcaption className="field-hint">Иллюстрация · {photo.credit}</figcaption>
      </figure>}
      {uploaded && <Image src={`/api/trips/${tripId}/photos/${value}`} alt="Фотография поездки" width={280} height={160} unoptimized className="h-32 w-56 rounded object-cover" />}
    </>}
  </Field>
  {tripId && <Field label="Загрузить фото (JPEG, PNG или WebP)" hint="Фото будет уменьшено и сжато перед загрузкой." error={error} wide>
    <input type="file" accept="image/jpeg,image/png,image/webp" onChange={async event => {
      const file = event.target.files?.[0];
      event.target.value = "";
      if (!file) return;
      cancel();
      const current = sequence.current;
      const controller = new AbortController();
      request.current = controller;
      setError(""); setBusy(true); busyCallback.current?.(true);
      try {
        objectUrl.current = URL.createObjectURL(file);
        setPreview(objectUrl.current);
        const prepared = await preparePhoto(file);
        if (sequence.current !== current) return;
        const response = await fetch(`/api/trips/${tripId}/photos`, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "image/jpeg", "X-Requested-With": "TravelClub" }, body: prepared, signal: controller.signal });
        if (!response.ok) throw new Error("Не удалось загрузить фото. Проверьте сеть и повторите загрузку.");
        const result: unknown = await response.json();
        if (!result || typeof result !== "object" || !("id" in result) || typeof result.id !== "string" || !uploadId.test(result.id)) throw new Error("Не удалось подтвердить загрузку. Попробуйте ещё раз.");
        if (sequence.current === current) onChange(result.id);
      } catch (reason) {
        if (sequence.current === current) setError(reason instanceof Error && reason.message && reason.name !== "TypeError" ? reason.message : "Не удалось загрузить фото. Проверьте сеть и повторите загрузку.");
      } finally {
        if (sequence.current === current) {
          request.current = null; clearPreview(); setBusy(false); busyCallback.current?.(false);
        }
      }
    }} />
    {busy && <button type="button" onClick={() => { cancel(); setError(""); }}>Отменить загрузку</button>}
  </Field>}
  </>;
}
