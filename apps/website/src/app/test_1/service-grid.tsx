"use client";

import { useState } from "react";
import { Variants } from "./variants";
import { RouteArt } from "./route-art";
import styles from "./services.module.css";

const services = [
    { n: "01", name: "Консультация", en: "Travel Consult", image: "istanbul-cafe.jpg", summary: "Определиться с направлением, датами и бюджетом.", result: "Рекомендации и письменная сводка для вашей поездки.", details: "Одна онлайн-встреча на 60 минут по одной поездке, сравним до трёх направлений. Полная оплата до консультации. Подробный маршрут, бронирования и поддержка в пути не входят.", href: "/start", action: "Обсудить консультацию" },
    { n: "02", name: "Индивидуальный маршрут", en: "Travel Design", image: "beijing-hutong.jpg", summary: "Собрать поездку в продуманный план.", result: "Маршрут для самостоятельного путешествия: программа, логистика и ориентир бюджета.", details: "Вы сами бронируете и оплачиваете услуги поставщиков. Поддержка в пути и гарантии получения визы не входят. Стоимость и сроки уточняются.", href: "/start?format=route", action: "Создать маршрут" },
    { n: "03", name: "Поддержка в поездке", en: "Travel Support", image: "thailand-boat.jpg", summary: "Получать помощь, когда планы меняются.", result: "Удалённая организационная поддержка по согласованному графику.", details: "Пакет — 7 последовательных календарных дней, связь в согласованном мессенджере. График и время ответа согласуем заранее. Маршрут, составленный не Travel Club, требует предварительного изучения. Круглосуточная и экстренная помощь, медицинские и юридические консультации, оплата поставщиков и полная переработка маршрута не входят.", href: "/start", action: "Обсудить поддержку" },
    { n: "04", name: "Прогулка по Москве", en: "Moscow Guide", image: "test3-12900779.jpg", summary: "Познакомиться с городом через местную культуру.", result: "Групповая прогулка по подготовленному маршруту с сопровождающим.", details: "3–4 часа, до 6 человек; индивидуальная прогулка возможна по запросу. Дата, язык и маршрут согласуются. Билеты, питание и трансферы не входят.", href: "/start?format=moscow_guide", action: "Открыть Москву" },
];

const photos: Record<string, string> = {
  "01": "club-evening.jpg",
  "02": "china-suzhou-canals-stock.jpg",
  "03": "test1-thailand-train-32259208.jpg",
  "04": "test3-12900779.jpg",
};

export function ServiceGrid() {
  const [value, setValue] = useState("original");
  const original = value === "original";
  const [consult, design, support, moscow] = services;
  const ordered = original ? services : [design, consult, support, moscow];
  return <>
    <Variants label="Оформление услуг" options={{ original: "Текущий", photo: "Фото", map: "Карты", hybrid: "Гибрид" }}
      value={value} onChange={setValue} />
    <div className={`${styles.grid} ${original ? "" : styles.editorial}`} data-variant={value}>{ordered.map((item, index) => <article className={styles.card} data-design={item === design} key={item.n}>
      <div className={styles.photo} style={value === "map" ? undefined : { backgroundImage: `url(/website/assets/photos/${original ? item.image : photos[item.n]})` }} aria-hidden="true">
        {(value === "map" || value === "hybrid") && <RouteArt id={item.n} overlay={value === "hybrid"} />}
        <span>{original ? item.n : `0${index + 1}`} / 04</span></div>
      <div className={styles.cardBody}><p className={styles.en}>{item.en}</p><h3>{item.name}</h3><p className={styles.task}>{item.summary}</p><p className={styles.result}><b>Результат</b><br />{item.result}</p>
      <details className={styles.details}><summary>{item.n === "02" ? "Состав и тарифы" : "Состав и условия"} <span aria-hidden="true">+</span></summary><p>{item.details}</p>{item.n === "02" && <p>Сравнение тарифов Base / Plus / Global — под карточками.</p>}</details>
      <a className={styles.action} href={item.href}>{item.action} <span aria-hidden="true">↗</span></a></div></article>)}</div>
  </>;
}
