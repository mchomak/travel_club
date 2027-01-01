import Link from "next/link";
import { ChevronUp } from "lucide-react";
import { BrandLogo } from "@/components/website-home/brand-logo";
import { PUBLIC_NAVIGATION_LINKS } from "@/components/public-site/public-navigation";
import { EditableImage } from "./editable-image";
import { Services } from "./services";
import { TravelStories } from "./travel-stories";
import s from "./experiment-home.module.css";

function Hero() {
  return <section id="hero" data-edition="4" data-revision="1" className={s.hero} aria-labelledby="hero-title">
    <EditableImage slotId="hero-terrace" className={s.backdrop} background preload />
    <div className={s.heroInner}>
      <BrandLogo className={s.heroLogo} />
      <div className={s.reading}>
          <svg className={s.horizon} viewBox="0 0 960 200" fill="none" aria-hidden="true">
            <path id="ridge" d="M12 182C118 185 149 146 243 157S376 118 423 137 538 113 551 97 626 92 673 97 764 22 948 20" />
            <text dy="-10"><textPath href="#ridge" startOffset="51%">Му Канг Чай, Вьетнам</textPath></text>
          </svg>
        <h1 id="hero-title">Куда — важно<span>С кем — важнее</span></h1>
        <div className={s.intro}>
          <p>Разрабатываем индивидуальные маршруты, помогаем организовать путешествие и собираем небольшие группы для авторских поездок.</p>
          <div className={s.actions}>
            <a className={s.button} href="#formats">Выбрать услугу</a>
            <a className={s.outline} href="#next-issue">Авторские поездки</a>
          </div>
        </div>
      </div>
    </div>
  </section>;
}

function NextIssue() {
  return <section id="next-issue" data-edition="3" data-revision="1" className={s.issue} aria-labelledby="issue-title">
    <div className={s.cover}>
      <div className={s.disc}>
        <EditableImage slotId="next-table" background sizes="(max-width: 700px) 76vw, 39vw" />
      </div>
      <div className={s.issueType} aria-hidden="true"><span>NEXT</span><span>ISSUE</span></div>
      <svg className={s.orbit} viewBox="0 0 400 400" aria-hidden="true">
        <defs><path id="orbit" d="M200 25 A175 175 0 0 1 200 375" /></defs>
        <text><textPath href="#orbit" startOffset="50%" textAnchor="middle">Ещё не на карте. Уже в планах.</textPath></text>
      </svg>
    </div>
    <div className={s.issueText}>
      <h2 id="issue-title">Первая поездка<span>Едем вместе.</span></h2>
      <p>Собираем первую небольшую группу Travel Club. Мы выберем маршрут, договоримся о жилье и трансферах и поедем вместе с вами.</p>
      <p>Оставьте контакт. Как только программа будет готова, пришлём направление, даты и стоимость.</p>
      <div className={s.actions}>
        <a className={s.button} href="/start?format=group&source=home">Узнать о старте</a>
        <a className={s.link} href="/formats">Как устроены поездки</a>
      </div>
      <small>Предварительная заявка бесплатна и ни к чему не обязывает.</small>
    </div>
  </section>;
}

function Approach() {
  return <section id="point-of-view" data-edition="4" data-revision="1" className={s.approach} aria-labelledby="approach-title">
    <div className={s.approachTitle}>
      <h2 id="approach-title">Наш подход.</h2>
      <p>Когда мы планируем поездку, первый вопрос всегда один. <strong>С кем вы едете?</strong></p>
    </div>
    <figure>
      <EditableImage slotId="approach-table" background sizes="(max-width: 680px) 100vw, 40vw" />
      <figcaption>Стамбул, Арнавуткёй</figcaption>
    </figure>
    <div className={s.values}>
      <article><h3>Люди имеют значение.</h3>
        <p>Кому-то за завтраком хочется обсудить планы на день, а кому-то — побыть наедине с кофе. Заранее узнаём привычки каждого, чтобы <strong>вместе было комфортно.</strong></p></article>
      <article><h3>Меньше точек. Больше времени.</h3>
        <p>Оставляем <strong>место для спонтанности.</strong> Если вам захочется свернуть на незнакомую улицу или задержаться у моря, в расписании будет время и на это.</p></article>
      <article><h3>Вкус — не роскошь.</h3>
        <p>Обсуждаем, <strong>что важно именно вам.</strong> Иногда лучше выбрать простой отель у вокзала, а сэкономленные деньги потратить на ужин с местным шефом.</p></article>
    </div>
  </section>;
}

function Conversation() {
  return <section id="final-cta" data-edition="2" data-revision="1" className={s.conversation} aria-labelledby="conversation-title">
    <div className={s.start}>
      <h2 id="conversation-title">Начнём<br />с разговора.</h2>
      <div>
        <p>Поделитесь идеей поездки. Даже если пока вы знаете только месяц и с кем хотите поехать, этого достаточно для начала.</p>
        <div className={s.actions}>
          <a className={s.button} href="/start">Обсудить поездку</a>
          <a className={s.link} href="#formats">Сначала сравнить форматы</a>
        </div>
      </div>
    </div>
    <ol className={s.steps}>
      <li><h3>Рассказываете.</h3>Когда вы свободны, кто едет с вами и сколько планируете потратить.</li>
      <li><h3>Обсуждаем.</h3>Выбираем формат поездки и уточняем, какая помощь вам нужна.</li>
      <li><h3>Договариваемся.</h3>Согласуем стоимость работы, сроки и то, что вы получите в итоге.</li>
    </ol>
  </section>;
}

function Footer() {
  return <footer id="footer" data-edition="2" data-revision="1" className={s.footer}>
    <div className={s.footerGrid}>
      <div className={s.brand}>
        <Link href="/" aria-label="Travel Club — главная"><BrandLogo className={s.logo} /></Link>
        <p>Независимая редакция<br />ваших путешествий.</p>
      </div>
      <nav aria-label="Навигация внизу страницы">
        <h2>Навигация</h2>
        {PUBLIC_NAVIGATION_LINKS.map(link => <a key={link.href} href={link.href}>{link.label}</a>)}
      </nav>
      <nav aria-label="Документы">
        <h2>Документы</h2>
        <a href="/legal">Правовая информация</a>
        <a href="/privacy">Конфиденциальность</a>
        <a href="/personal-data">Персональные данные</a>
        <a href="/thanks">О демонстрации</a>
      </nav>
    </div>
    <p className={s.notice}>Документы и условия работы готовятся к запуску сайта.</p>
    <div className={s.bottom}>
      <span>© 2026 Travel Club</span>
      <a href="#top" aria-label="Наверх"><ChevronUp aria-hidden="true" size={20} /></a>
    </div>
  </footer>;
}

export function ExperimentHome() {
  return <>
    <main id="main" tabIndex={-1}>
      <Hero />
      <Services />
      <NextIssue />
      <TravelStories />
      <Approach />
      <Conversation />
    </main>
    <Footer />
  </>;
}
