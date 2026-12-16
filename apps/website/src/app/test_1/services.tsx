import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import styles from "./services.module.css";
// Add an approved public PDF and optional preview image here when available.
export const exampleConfig: {
    visible: boolean;
    pdfUrl: string | null;
    previewUrl: string | null;
} = { visible: true, pdfUrl: null, previewUrl: null };
export function validLocalPdf(url: string | null, publicDir = path.join(process.cwd(), "public")) {
    if (!url || url.startsWith("//") || !/^\/[a-zA-Z0-9_/-]+\.pdf$/i.test(url) || url.includes(".."))
        return false;
    const file = path.join(publicDir, url.slice(1));
    try {
        return existsSync(file) && readFileSync(file).subarray(0, 5).toString() === "%PDF-";
    }
    catch {
        return false;
    }
}
const services = [
    { n: "01", name: "Консультация", en: "Travel Consult", image: "istanbul-cafe.jpg", summary: "Определиться с направлением, датами и бюджетом.", result: "Рекомендации и письменная сводка для вашей поездки.", details: "Одна онлайн-встреча на 60 минут по одной поездке, сравним до трёх направлений. Полная оплата до консультации. Подробный маршрут, бронирования и поддержка в пути не входят.", href: "/start", action: "Обсудить консультацию" },
    { n: "02", name: "Индивидуальный маршрут", en: "Travel Design", image: "beijing-hutong.jpg", summary: "Собрать поездку в продуманный план.", result: "Маршрут для самостоятельного путешествия: программа, логистика и ориентир бюджета.", details: "Вы сами бронируете и оплачиваете услуги поставщиков. Поддержка в пути и гарантии получения визы не входят. Стоимость и сроки уточняются.", href: "/start?format=route", action: "Создать маршрут" },
    { n: "03", name: "Поддержка в поездке", en: "Travel Support", image: "thailand-boat.jpg", summary: "Получать помощь, когда планы меняются.", result: "Удалённая организационная поддержка по согласованному графику.", details: "Пакет — 7 последовательных календарных дней, связь в согласованном мессенджере. График и время ответа согласуем заранее. Маршрут, составленный не Travel Club, требует предварительного изучения. Круглосуточная и экстренная помощь, медицинские и юридические консультации, оплата поставщиков и полная переработка маршрута не входят.", href: "/start", action: "Обсудить поддержку" },
    { n: "04", name: "Прогулка по Москве", en: "Moscow Guide", image: "test3-12900779.jpg", summary: "Познакомиться с городом через местную культуру.", result: "Групповая прогулка по подготовленному маршруту с сопровождающим.", details: "3–4 часа, до 6 человек; индивидуальная прогулка возможна по запросу. Дата, язык и маршрут согласуются. Билеты, питание и трансферы не входят.", href: "/start?format=moscow_guide", action: "Открыть Москву" },
];
function validPreview(url: string | null) {
    if (!url || url.startsWith("//") || !/^\/[a-zA-Z0-9_/-]+\.(jpg|jpeg|png|webp)$/i.test(url))
        return false;
    return existsSync(path.join(process.cwd(), "public", url.slice(1)));
}
export function Services() {
    const pdfReady = validLocalPdf(exampleConfig.pdfUrl);
    return <section id="formats" className={styles.section} aria-labelledby="services-title">
    <div className={styles.header}><div><p className={styles.eyebrow}>TRAVEL CLUB / УСЛУГИ</p><h2 id="services-title">Путешествуйте<br />по-своему.</h2></div><div><p className={styles.intro}>От первой консультации до поддержки в путешествии. Вы сами решаете, что доверить нам, а что оставить за собой.</p><a className={styles.help} href="/start?format=undecided">Не знаю, что выбрать <span aria-hidden="true">↗</span></a></div></div>
    <div className={styles.grid}>{services.map(item => <article className={styles.card} key={item.n}>
      <div className={styles.photo} style={{ backgroundImage: `url(/website/assets/photos/${item.image})` }} aria-hidden="true"><span>{item.n} / 04</span></div>
      <div className={styles.cardBody}><p className={styles.en}>{item.en}</p><h3>{item.name}</h3><p className={styles.task}>{item.summary}</p><p className={styles.result}><b>Результат</b><br />{item.result}</p>
      <details className={styles.details}><summary>{item.n === "02" ? "Состав и тарифы" : "Состав и условия"} <span aria-hidden="true">+</span></summary><p>{item.details}</p>{item.n === "02" && <p>Сравнение тарифов Base / Plus / Global — под карточками.</p>}</details>
      <a className={styles.action} href={item.href}>{item.action} <span aria-hidden="true">↗</span></a></div></article>)}</div>
    <details className={styles.tariffs}><summary>Сравнить тарифы Travel Design · Base / Plus / Global <span aria-hidden="true">+</span></summary><div className={styles.comparison}><p>Тариф определяется по всем лимитам; за пределами Global — отдельная оценка.</p><div className={styles.tableWrap}><table><caption>Сравнение маршрутов</caption><thead><tr><th>Тариф</th><th>Дни</th><th>Страны</th><th>Базы</th><th>Переезды</th><th>Правки</th></tr></thead><tbody><tr><th>Base</th><td>до 10</td><td>1</td><td>1</td><td>0</td><td>1 раунд</td></tr><tr><th>Plus</th><td>до 14</td><td>1</td><td>до 3</td><td>до 2</td><td>2 раунда</td></tr><tr><th>Global</th><td>до 30</td><td>до 3</td><td>до 5</td><td>до 4</td><td>2 раунда</td></tr></tbody></table></div><p>Base — программа на каждый день без почасового расписания. Plus — подробная программа с ориентировочным временем. Global включает международную логистику. База — место ночёвки; выезд с возвращением не считается сменой базы. Доплат за отдельные дни нет.</p></div></details>
    {exampleConfig.visible && <div className={styles.example}>
      <div className={styles.paper} aria-hidden="true" style={validPreview(exampleConfig.previewUrl) ? { backgroundImage: `url(${exampleConfig.previewUrl})`, backgroundSize: "cover", backgroundPosition: "top" } : undefined}>
        {!validPreview(exampleConfig.previewUrl) && <><small>TRAVEL CLUB / МАКЕТ</small><strong>Ваше<br />путешествие</strong><svg className={styles.paperMap} viewBox="0 0 220 100" fill="none"><path d="M-10 75C32 32 52 102 101 65S171 5 230 37M-10 84C32 41 52 111 101 74S171 14 230 46M-10 66C32 23 52 93 101 56S171 -4 230 28" stroke="#c9c6b3" strokeWidth=".7"/><path d="M27 72C57 27 81 80 114 51S164 35 191 20" stroke="#b93625" strokeWidth="1.5" strokeDasharray="3 3"/><circle cx="27" cy="72" r="3" fill="#b93625"/><circle cx="114" cy="51" r="3" fill="#b93625"/><circle cx="191" cy="20" r="3" fill="#b93625"/></svg><small>ПРОГРАММА / ДЕНЬ 01</small><div className={styles.paperLines}/></>}
      </div>
      <div><p className={styles.eyebrow}>TRAVEL DESIGN / РЕЗУЛЬТАТ</p><h3>Пример индивидуального маршрута</h3><p>{pdfReady ? "Посмотрите пример, чтобы представить результат работы." : "Здесь появится пример, который поможет представить результат работы."} {!validPreview(exampleConfig.previewUrl) && "Изображение — условный макет, не готовый маршрут."}</p>{pdfReady ? <a className={styles.action} href={exampleConfig.pdfUrl!} download>Скачать пример PDF ↗</a> : <p className={styles.pending}>Пример в подготовке</p>}</div>
    </div>}
  </section>;
}
