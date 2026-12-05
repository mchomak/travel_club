import Image from "next/image";
import styles from "./services.module.css";

function Photo({ src, alt, wide = false }: { src: string; alt: string; wide?: boolean }) {
  return <Image className={`${styles.photo} ${wide ? styles.widePhoto : ""}`} src={src} alt={alt} width={2000} height={1333} sizes="(max-width: 700px) 100vw, 60vw" unoptimized />;
}

function Action({ href, children, red = false }: { href: string; children: string; red?: boolean }) {
  return <a className={`${styles.action} ${red ? styles.redAction : ""}`} href={href}>{children}<span aria-hidden="true">↗</span></a>;
}

export function Services() {
  return <section className={styles.services} id="formats" aria-labelledby="formats-title" data-design-section="formats">
    <div className={styles.wrap}>
      <div className={styles.intro}>
        <div><h2 id="formats-title">Продуманные <em>путешествия</em><span className={styles.dot}>.</span></h2><p className={styles.introText}>Четыре услуги — от выбора направления и разработки маршрута до поддержки в дороге и знакомства с Москвой.</p></div>
        <Photo src="/website/assets/photos/test3-37178122.jpg" alt="Панорама Стамбула и мечети на берегу Босфора" />
      </div>
      <article className={styles.feature}>
        <div className={styles.identity}><span className={styles.number}>01</span><div><p className={styles.eyebrow}>Персональная консультация</p><h3>Travel Consult</h3><p className={styles.subtitle}>Помогаем определиться с направлением, датами, бюджетом и форматом поездки.</p></div></div>
        <div className={styles.copy}><p>Обсуждаем ваши идеи, интересы и планы на путешествие.</p><p>Результат — рекомендации и понятный план дальнейших действий.</p><Action href="/start">Записаться на консультацию</Action></div>
      </article>
      <div className={`${styles.intro} ${styles.designIntro}`}>
        <div><h2>Маршрут, созданный <em>для вас</em><span className={styles.dot}>.</span></h2><p className={styles.introText}>Путешествие начинается с продуманного плана.</p></div>
        <Photo src="/website/assets/photos/test3-36086093.jpg" alt="Дорога вдоль средиземноморского побережья" wide />
      </div>
      <article className={styles.feature}>
        <div className={styles.identity}><span className={styles.number}>02</span><div><p className={styles.eyebrow}>Индивидуальный маршрут</p><h3>Travel Design</h3><p className={styles.subtitle}>Создание маршрута вашего путешествия.</p></div></div>
        <div className={styles.copy}><p>Создаём индивидуальный маршрут с учётом ваших интересов, времени и бюджета: программа по дням, места, логистика и рекомендации.</p></div>
      </article>
      <div className={styles.tariffs} aria-label="Тарифы Travel Design">
        <p className={styles.eyebrow}>Тарифы<br />Travel Design</p>
        <div><h4>Base</h4><p>Маршрут для поездки с одной базой проживания.</p></div>
        <div><h4>Plus</h4><p>Детализированный маршрут с несколькими базами проживания в одной стране.</p></div>
        <div><h4>Global</h4><p>Разработка сложного маршрута, в том числе по нескольким странам.</p></div>
        <Action href="/start?format=route">Создать маршрут</Action>
      </div>
      <div className={styles.remaining}><h2>Поддержка в пути и новые открытия<span className={styles.dot}>.</span></h2><p>Для путешествия и знакомства с городом.</p></div>
      <article className={styles.compact}>
        <div className={styles.identity}><span className={styles.number}>03</span><div><p className={styles.eyebrow}>Поддержка в поездке</p><h3>Travel Support</h3><p className={styles.subtitle}>Помощь во время путешествия.</p></div></div>
        <Photo src="/website/assets/photos/test3-4401167.jpg" alt="Зал ожидания аэропорта с видом на самолёт" />
        <div className={styles.copy}><p>Помогаем с организационными вопросами и изменениями планов во время путешествия.</p><Action href="/start">Обсудить поддержку</Action></div>
      </article>
      <article className={styles.compact}>
        <div className={styles.identity}><span className={styles.number}>04</span><div><p className={styles.eyebrow}>Москва изнутри</p><h3>Moscow Guide</h3><p className={styles.subtitle}>Знакомство с городом.</p></div></div>
        <Photo src="/website/assets/photos/test3-12900779.jpg" alt="Москва-река и Кремль" />
        <div className={styles.copy}><p>Знакомство с Москвой в формате прогулки по подготовленному маршруту.</p><Action href="/start?format=moscow_guide">Открыть Москву</Action></div>
      </article>
      <div className={styles.help}><h3>Не уверены, какая услуга вам подойдёт?</h3><p>Расскажите о своих планах — поможем выбрать подходящий формат.</p><Action href="/start?format=undecided" red>Помогите выбрать</Action></div>
    </div>
  </section>;
}
