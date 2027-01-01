"use client";

import Image from "next/image";
import { useState } from "react";
import { EditorialSymbol } from "@/components/website-home/editorial-symbol";
import { Variants } from "./variants";
import styles from "./services.module.css";

const tariffs = [
  { name: "Base", days: "до 10 дней", scope: "1 страна, 1 база, без переездов", detail: "План по дням. 1 раунд правок." },
  { name: "Plus", days: "до 14 дней", scope: "1 страна, до 3 баз и 2 переездов", detail: "Программа с примерным временем. 2 раунда правок." },
  { name: "Global", days: "до 30 дней", scope: "до 3 стран, 5 баз и 4 переездов", detail: "Международная логистика. 2 раунда правок." },
];

const otherServices = [
  { name: "Travel Consult", copy: "Обсудим направление, даты и бюджет поездки.", href: "/start", action: "Обсудить консультацию" },
  { name: "Travel Support", copy: "Поможем с организационными вопросами в пути.", href: "/start", action: "Обсудить поддержку" },
  { name: "Moscow Guide", copy: "Покажем Москву на прогулке с сопровождающим.", href: "/start?format=moscow_guide", action: "Открыть Москву" },
];

function Arrow() {
  return <EditorialSymbol name="onward" />;
}

export function Services() {
  const [image, setImage] = useState("photo");
  const [showTariffs, setShowTariffs] = useState("collapsed");

  return <section id="formats" className={styles.section} aria-labelledby="services-title">
    <Variants label="Оформление услуг" options={{ photo: "Фото", white: "Белый маршрут", red: "Красный маршрут" }} value={image} onChange={setImage} />
    <div className={styles.wrap}>
      <header className={styles.header}>
        <h2 id="services-title">Путешествуйте<br />по-своему.</h2>
        <a href="/start?format=undecided">Помогите выбрать услугу <Arrow /></a>
      </header>
      <article className={styles.feature}>
        <div className={styles.photo} data-route={image}>
          <Image src="/website/assets/photos/thailand-boat.jpg" alt="Лодка у известняковых скал Таиланда" fill
            sizes="(max-width: 720px) 92vw, (max-width: 1100px) 52vw, 660px" />
          {image !== "photo" && <svg viewBox="0 0 360 220" fill="none" aria-hidden="true">
            <path d="M30 165C53 177 84 168 109 148S147 121 170 129 207 146 223 122 251 82 273 88 303 62 326 48" />
          </svg>}
        </div>
        <div className={styles.copy}>
          <h3>Travel Design</h3>
          <p className={styles.subtitle}>Индивидуальный маршрут</p>
          <p>Подготовим программу по дням, продумаем логистику и дадим ориентир по бюджету для самостоятельного путешествия.</p>
          <a className={styles.primary} href="/start?format=route">Создать маршрут <Arrow /></a>
        </div>
      </article>
      <div className={styles.tariffControls}>
        <Variants label="Показ тарифов Travel Design" options={{ collapsed: "Тарифы по нажатию", visible: "Тарифы сразу" }} value={showTariffs} onChange={setShowTariffs} />
      </div>
      <details key={showTariffs} open={showTariffs === "visible"} className={styles.tariffs}>
        <summary>Сравнить тарифы Travel Design</summary>
        <dl>
          {tariffs.map(tariff => <div key={tariff.name}>
            <dt>{tariff.name}</dt>
            <dd><strong>{tariff.days}</strong> · {tariff.scope}</dd>
            <dd>{tariff.detail}</dd>
          </div>)}
        </dl>
        <p>База — место ночёвки. Маршруты за пределами лимитов Global оцениваем отдельно.</p>
      </details>
      <div className={styles.others}>
        {otherServices.map(service => <article key={service.name}>
          <h3>{service.name}</h3>
          <p>{service.copy}</p>
          <a href={service.href}>{service.action} <Arrow /></a>
        </article>)}
      </div>
    </div>
  </section>;
}
