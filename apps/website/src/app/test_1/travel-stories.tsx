"use client";

import Image from "next/image";
import { useState } from "react";
import photos from "./photos.json";
import styles from "./travel-stories.module.css";

const stories=[
  {
    slug: "china",
    country: "Китай",
    year: "2025",
    number: "01",
    image: photos["china.shanghai.panorama"],
    title: "От семейного стола до огней Шанхая",
    text: "Во Внутренней Монголии нас встретила семья друга Гуаньхуна: домашний стол и китайский Новый год. Позже — ночной поезд в Шанхай и огни большого города.",
    chapters: 6,
  },
  {
    slug: "thailand",
    country: "Таиланд",
    year: "2026",
    number: "02",
    image: photos["thailand.road.train_window"],
    title: "Поезд, паром, острова",
    text: "Из Бангкока мы отправились на юг по железной дороге: за окном сменялись поля, деревни и джунгли. У побережья пересели на паром к островам.",
    chapters: 7,
  },
  {
    slug: "madagascar",
    country: "Мадагаскар",
    year: "2025",
    number: "03",
    image: photos["madagascar.hero.baobabs"],
    title: "Большой остров и люди",
    text: "На острове запомнились не только баобабы: по дороге мы познакомились с Цитирани, который когда-то учился в Одессе и говорил по-русски.",
    chapters: 7,
  },
] as const;

function Lantern() {
  return <svg className={styles.lantern} viewBox="0 0 220 270" fill="none" aria-hidden="true">
    <defs><path id="stories-ring" d="M 34,125 a 76,76 0 1,1 152,0" /></defs>
    <text fill="currentColor" fontSize="7" letterSpacing="2.3"><textPath href="#stories-ring" startOffset="50%" textAnchor="middle">TRAVEL CLUB / FIELD NOTES</textPath></text>
    <path d="M8 103c12-6 18-6 30 0s18 6 30 0m-60 7c12-6 18-6 30 0s18 6 30 0m84 30c12-6 18-6 30 0s18 6 30 0m-60 7c12-6 18-6 30 0s18 6 30 0" stroke="currentColor" strokeWidth=".8" />
    <circle cx="110" cy="125" r="91" stroke="currentColor" strokeWidth="1" strokeDasharray="2 4" />
    <circle cx="110" cy="125" r="84" stroke="currentColor" strokeWidth=".6" />
    <path d="M16 91h35m-39 7h30m136 49h32m-25 7h23M110 8v28m-8 0h16m-11-6h6M92 40h36l4 7H88l4-7Zm-4 9c-32 19-33 86 0 105h44c33-19 32-86 0-105H88Zm4 106h36l-4 8H96l-4-8Z" stroke="currentColor" strokeWidth="1.5" />
    <path d="M110 50v104M98 50c-17 25-17 79 0 104m24-104c17 25 17 79 0 104M90 52c-26 30-26 70 0 100m40-100c26 30 26 70 0 100M87 73h46M83 94h54M83 116h54M87 137h46M98 163v7h24v-7m-12 7v17m-8 0h16l3 7H99l3-7Zm-1 7-5 34m9-34-2 41m6-41v44m5-44 2 41m3-41 5 34" stroke="currentColor" strokeWidth=".8" />
    <path d="M72 205c12 6 22 9 38 9s27-3 39-9M75 211c10 5 20 8 30 9m10 0c11-1 21-4 31-9" stroke="currentColor" strokeWidth=".7" />
    <path d="M92 55c-15 17-22 41-20 66m56-66c15 17 22 41 20 66M91 61h38M86 80h48M84 101h52M84 108h52M86 129h48M92 149h36M95 44h30M97 158h26M101 192h18M103 197l-3 26m7-26-1 30m7-30 1 30m4-30 3 26" stroke="currentColor" strokeWidth=".65" />
    <text x="110" y="246" textAnchor="middle" fill="currentColor" fontSize="8" letterSpacing="3">FIELD NOTES · 01</text>
  </svg>;
}

function Photo({ story }: { story: typeof stories[number] }) {
  const photo=story.image;
  return <figure className={styles.figure}>
    <div className={styles.image}>{photo.src&&<Image src={photo.src} alt={photo.alt} fill sizes="(max-width: 700px) 90vw, 45vw" style={{ objectFit: "cover",objectPosition: photo.objectPosition }} />}</div>
    <figcaption>Иллюстративное фото · {photo.sourceUrl? <a href={photo.sourceUrl} target="_blank" rel="noreferrer">{photo.attribution||"Источник"}</a>:photo.attribution}{"license" in photo&&photo.license&&<> / <a href={photo.license} target="_blank" rel="noreferrer">лицензия</a></>}</figcaption>
  </figure>;
}

function Story({ story,featured=false }: { story: typeof stories[number]; featured?: boolean }) {
  return <article id={`field-note-${story.slug}`} data-country={story.slug} className={`${styles.story} ${featured? styles.featured:""}`}>
    <Photo story={story} />
    <div className={styles.copy}><div className={styles.meta}><span>{story.number} / {story.country}</span><span>{story.year} · {story.chapters} глав</span></div>
      <h3>{story.title}</h3>
      <p>{story.text}</p>
      <a className={styles.read} href={`/stories/${story.slug}`}>Читать историю <span aria-hidden="true">↗</span></a></div>
  </article>;
}

export function TravelStories() {
  const [variant,setVariant]=useState<1|2>(2);
  return <section id="field-notes" className={styles.section} aria-labelledby="travel-stories-title">
    <div className={styles.wrap}>
      <div className={styles.switcher} role="group" aria-label="Вариант блока историй"><span>Сравнение вариантов</span>
        <button type="button" aria-pressed={variant===1} onClick={() => setVariant(1)}>I — Три обложки</button>
        <button type="button" aria-pressed={variant===2} onClick={() => setVariant(2)}>II — Один выбор в дороге</button></div>
      <header className={styles.header}><div><p className={styles.kicker}>FIELD NOTES / ЛИЧНЫЙ АРХИВ</p><h2 id="travel-stories-title">Наши<br /><em>поездки.</em></h2></div>
      <div className={styles.intro}><span className={styles.introNumber}>01—03</span><p>Сначала мы просто путешествовали сами: с друзьями, через города и острова. Из этих поездок постепенно вырос Travel Club.</p>
        <p>В архиве — личные путешествия основателей. Первую групповую поездку клуба мы ещё готовим.</p></div><Lantern /></header>
      {variant===1? <div className={styles.covers}>{stories.map(story => <Story key={story.slug} story={story} />)}</div>:<div className={styles.editorial}><Story story={stories[0]} featured /><div className={styles.episodes}>{stories.slice(1).map(story => <Story key={story.slug} story={story} />)}</div></div>}
      <div className={styles.archive}><span>Три путешествия / множество историй</span><a href="/archive">Все истории <span aria-hidden="true">↗</span></a></div>
    </div>
  </section>;
}
