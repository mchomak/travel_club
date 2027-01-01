import { VariantSection } from "./variants";
import { TravelStories } from "./travel-stories";
import { EditableImage } from "./editable-image";
import { BrandLogo } from "@/components/website-home/brand-logo";
import { EditorialSymbol } from "@/components/website-home/editorial-symbol";
import s from "@/components/website-home/concept.module.css";
import experiment from "./experiment-home.module.css";
import { Services } from "./services";

function Arrow() { return <EditorialSymbol name="onward" />; }

export function ExperimentHome() {
  return <div className={`${s.root} ${experiment.root}`} data-editorial-home="website">
    <div>
      <VariantSection label="Первый экран" initial="sun" options={{ sun: "Солнечный", contrast: "Контрастный" }}
        className={`${s.hero} ${experiment.hero}`} id="hero" data-design-section="hero" data-page-hero aria-labelledby="hero-title">
        <EditableImage slotId="hero-terrace" className={s.heroPhoto} background preload sizes="100vw" />
        <div className={`${s.heroShade} ${experiment.shade}`} aria-hidden="true" />
        <div className={`${s.heroInner} ${experiment.heroInner}`}>
          <div className={experiment.heroTop}><BrandLogo className={experiment.heroLogo} /></div>
          <div className={experiment.reading}>
            <h1 id="hero-title">Куда — важно<span>С кем — важнее</span></h1>
            <div className={experiment.heroCopy}>
              <p>Разрабатываем индивидуальные маршруты, помогаем организовать путешествие и собираем небольшие группы для авторских поездок.</p>
              <div className={`${s.actions} ${experiment.heroActions}`}>
                <a className={s.primary} href="#formats">Выбрать услугу <Arrow /></a>
                <a className={s.textLink} href="#next-issue">Авторские поездки <Arrow /></a>
              </div>
            </div>
          </div>
        </div>
      </VariantSection>

      <Services />

      <VariantSection label="Цвет следующей поездки" initial="blue" options={{ blue: "Синий акцент", red: "Красный акцент" }}
        className={`${s.next} ${experiment.next}`} id="next-issue" data-design-section="next" aria-labelledby="next-title">
        <div className={`${s.wrap} ${experiment.nextWrap}`}>
          <div className={experiment.nextVisual}>
            <EditableImage slotId="next-table" background sizes="(max-width: 720px) 94vw, 45vw" />
          </div>
          <div className={experiment.nextCopy}>
            <h2 id="next-title">Следующая поездка.</h2>
            <p>Готовим первую групповую поездку Travel Club с сопровождением. Сообщим направление, даты и стоимость, когда программа будет готова.</p>
            <div className={`${s.actions} ${experiment.nextActions}`}>
              <a className={s.primary} href="/start?format=group&source=home">Хочу узнать о поездке <Arrow /></a>
              <a className={s.textLink} href="/formats">Как устроены поездки <Arrow /></a>
            </div>
            <p className={experiment.note}>Заявка бесплатная и не считается бронированием.</p>
          </div>
        </div>
      </VariantSection>

      <TravelStories />

      <VariantSection label="Наш подход" initial="plain" options={{ plain: "Без графики", stamp: "Штамп", pencil: "Штрих" }} className={`${s.approach} ${experiment.approach}`} id="point-of-view" data-design-section="approach" aria-labelledby="approach-title">
        <div className={s.wrap}><div className={s.sectionIntro}><h2 id="approach-title">Наш<br /><span>подход.</span></h2><div><p className={s.serifLead}>Не только куда.<br />Ещё и как.</p><p data-type-role="body">Сначала мы просто ездили сами. Из маршрутов для друзей, разговоров и общих впечатлений выросли три принципа, по которым мы проектируем путешествия сегодня.</p></div></div><div className={s.approachGrid}><div className={s.values}>
          <article><EditorialSymbol name="companions" /><div><h3>Люди имеют значение.</h3><p>В поездке с группой важны не только маршрут и программа, но и люди, с которыми предстоит прожить эту историю. Поэтому для нас важна совместимость компании.</p><p>До того как выбирать места, обсуждаем, какой отдых вам нужен, с кем вы едете и что хотите привезти из путешествия помимо фотографий.</p></div></article>
          <article><EditorialSymbol name="waypoint" /><div><h3>Меньше точек. Больше времени.</h3><p>Не превращаем дни в гонку по достопримечательностям. Оставляем пространство для прогулок, разговоров и неожиданных находок.</p><p>Логистика помогает путешествию, когда не забирает всё внимание. Продумываем перемещения и ритм дней, оставляя место для спонтанности.</p></div></article>
          <article><EditorialSymbol name="ready" /><div><h3>Вкус — не роскошь.</h3><p>Продумываем расходы: вкладываемся в то, что действительно улучшает путешествие, и избегаем затрат ради статуса.</p><p>Обсуждаем приоритеты и бюджет заранее. Различаем стоимость нашей работы и расходы на поездку, а состав услуги согласуем до её начала.</p></div></article>
        </div><figure className={s.approachPhoto}><EditableImage slotId="approach-table" sizes="(max-width: 760px) 92vw, 38vw" /><figcaption>На полях / замечать жизнь между пунктами маршрута</figcaption></figure></div></div>
      </VariantSection>

      <VariantSection label="Финальный блок" initial="plain" options={{ plain: "Спокойный", accent: "С акцентом на кнопке" }} className={`${s.conversation} ${experiment.conversation}`} id="final-cta" data-design-section="conversation" aria-labelledby="conversation-title"><div className={s.wrap}><div className={s.sectionIntro}><h2 id="conversation-title">Начнём<br />с разговора.</h2><div><p className={s.lead}>Расскажите, куда хотите поехать, с кем и в каком формате. Мы обсудим ваши пожелания, возможности и подходящий вариант работы.</p><div className={`${s.actions} ${experiment.finalActions}`}><a className={s.primary} href="/start">Обсудить поездку <Arrow /></a><a className={s.textLink} href="#formats">Сначала сравнить форматы <Arrow /></a></div></div></div><div className={s.process}>
        <article><span><EditorialSymbol name="note" />Ваш запрос</span><h3>Рассказываете.</h3><p>Направление, сроки, состав компании, примерный бюджет и пожелания.</p></article><article><span><EditorialSymbol name="companions" />Наш разговор</span><h3>Обсуждаем.</h3><p>Выбираем формат, уточняем детали и предварительно оцениваем состав услуг.</p></article><article><span><EditorialSymbol name="direction" />Старт работы</span><h3>Договариваемся.</h3><p>Фиксируем условия и дальнейшие шаги. После согласования приступаем к работе.</p></article>
      </div></div></VariantSection>
    </div>
  </div>;
}
