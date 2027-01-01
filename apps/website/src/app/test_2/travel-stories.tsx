"use client";

import { EditableImage } from "./editable-image";
import { useState } from "react";
import { EditorialSymbol } from "@/components/website-home/editorial-symbol";
import { Variants } from "./variants";
import photos from "./photos.json";
import styles from "./travel-stories.module.css";

const stories = [
  {
    slug: "china",
    slot: "archive-china",
    country: "Китай",
    year: "2025",
    photo: photos["china.shanghai.panorama"],
    text: "Во Внутренней Монголии мы встретили китайский Новый год с семьёй друга. Потом отправились на юг через Пекин, Шанхай и Сучжоу до острова Хайнань.",
    route: "Внутренняя Монголия → Пекин → Шанхай → Сучжоу → Санья",
  },
  {
    slug: "madagascar",
    slot: "archive-madagascar",
    country: "Мадагаскар",
    year: "2025",
    photo: photos["madagascar.hero.baobabs"],
    text: "Мы пересекли остров от баобабов западного побережья до Сент-Мари. По пути останавливались в маленьких городах и знакомились с местными жителями.",
    route: "Антананариву → Анцирабе → западное побережье → Фианаранцуа → восточное побережье → Сент-Мари",
  },
  {
    slug: "thailand",
    slot: "thailand-islands",
    country: "Таиланд",
    year: "2026",
    photo: photos["thailand.hero.mask"],
    text: "Из Бангкока мы отправились поездом на юг через поля и джунгли. У побережья пересели на паром до островов.",
    route: "Пекин → Бангкок → юг Таиланда → Самуи → Пханган → Бангкок → Шанхай",
  },
] as const;

export function TravelStories() {
  const [variant, setVariant] = useState("country");
  return <section id="field-notes" className={styles.section} data-archive-theme={variant} aria-labelledby="travel-stories-title">
    <Variants label="Фон архива" options={{ country: "Плавная смена фона", paper: "Единый фон" }} value={variant} onChange={setVariant} />
    <header className={styles.header}>
      <h2 id="travel-stories-title">Наши поездки.</h2>
      <p>Личные путешествия основателей Travel Club.</p>
    </header>
    {stories.map(story => <article id={`field-note-${story.slug}`} key={story.slug} data-country={story.slug} className={styles.story}>
      <div className={styles.wrap}>
        <div className={styles.heading}><h3>{story.country}</h3><span>{story.year}</span></div>
        <figure className={styles.figure}>
          <EditableImage slotId={story.slot} background sizes="(max-width: 720px) 92vw, 52vw"
            source={{ src: story.photo.src, alt: story.photo.alt, position: story.photo.objectPosition }} />
          {story.slug === "china" && <>
            <svg viewBox="0 0 360 200" aria-hidden="true" fill="none">
              <path d="M116 28Q156 31 178 57T227 116Q211 115 208 123T145 177" />
            </svg>
            <figcaption>Схема маршрута</figcaption>
          </>}
        </figure>
        <div className={styles.copy}>
          <p>{story.text}</p>
          <p className={styles.route}>{story.route}</p>
          <a href={`/stories/${story.slug}`}>Читать дальше <EditorialSymbol name="onward" /></a>
        </div>
      </div>
    </article>)}
    <div className={styles.footer}><a href="/archive">Все истории <EditorialSymbol name="onward" /></a></div>
  </section>;
}
