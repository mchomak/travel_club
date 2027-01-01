import Image from "next/image";
import s from "./services.module.css";
import page from "./experiment-home.module.css";

const tariffs = [
  { name: "Base", story: "Для отдыха в одном месте. Выберем уютный район у моря и придумаем, куда съездить на день.", price: "7 000", days: "До 10 дней", scope: "Одна страна, одно место проживания", detail: "План по дням без привязки ко времени", edits: "Один раунд правок" },
  { name: "Plus", story: "Для тех, кто хочет увидеть одну страну с разных сторон. Свяжем несколько городов и оставим время на прогулки без плана.", price: "15 000", days: "До 14 дней", scope: "Одна страна, до трёх мест проживания", detail: "Расписание по времени и до двух переездов", edits: "Два раунда правок" },
  { name: "Global", story: "Для большого путешествия по двум или трём странам. Состыкуем перелёты, поезда и паромы, чтобы по пути было время выдохнуть.", price: "25 000", days: "До 30 дней", scope: "До трёх стран и пяти мест проживания", detail: "Международная логистика и до четырёх переездов", edits: "Два раунда правок" },
];

function Plans() {
  return <section id="plans" data-edition="2" data-revision="1" className={s.plans} aria-label="Тарифы Travel Design">
    {tariffs.map(tariff => <article key={tariff.name} className={tariff.name === "Plus" ? s.plus : undefined}>
      <h4>{tariff.name}</h4>
      <p className={s.price}>от <strong>{tariff.price}</strong> ₽</p>
      <p className={s.story}>{tariff.story}</p>
      <p className={s.days}>{tariff.days}</p>
      <ul>
        <li>{tariff.days}</li>
        <li>{tariff.scope}</li>
        <li>{tariff.detail}</li>
        <li>{tariff.edits}</li>
      </ul>
    </article>)}
  </section>;
}

function OtherServices() {
  return <section className={s.other} id="other-services" data-edition="2" data-revision="1" aria-label="Консультация и поддержка">
    <article>
      <Image src="/website/assets/photos/istanbul-tea-kubra.jpg" width={720} height={400} alt="Чай на террасе в Стамбуле" unoptimized />
      <div>
        <h3>Travel Consult</h3>
        <p>За час онлайн сравним до трёх направлений, обсудим сезон и бюджет. После встречи пришлём рекомендации в письменном виде.</p>
        <a className={page.button} href="/start">Записаться на консультацию</a>
      </div>
    </article>
    <article>
      <Image src="/website/assets/photos/test3-4401167.jpg" width={720} height={400} alt="У выхода на посадку" unoptimized />
      <div>
        <h3>Travel Support</h3>
        <p>Если в дороге изменятся планы, поможем разобраться с транспортом и перестроить день. Семь дней на связи в мессенджере по согласованному графику.</p>
        <a className={page.button} href="/start">Обсудить поддержку</a>
      </div>
    </article>
  </section>;
}

export function Services() {
  return <div className={s.services}>
    <section id="formats" data-edition="2" data-revision="1" aria-labelledby="formats-title" className={s.design}>
      <div className={s.intro}>
        <h2 id="formats-title">Путешествуйте<br />по-своему.</h2>
        <a href="/start?format=undecided" className={page.link}>Помогите выбрать</a>
      </div>
      <article className={s.feature}>
        <div className={s.image}>
          <Image src="/website/assets/photos/thailand-boat.jpg" fill sizes="(max-width: 680px) 100vw, 55vw" alt="Лодка у известняковых скал Таиланда" unoptimized />
          <svg className={s.track} viewBox="0 0 640 320" fill="none" aria-hidden="true">
            <path d="M0 213 C78 230 126 116 214 147 S344 264 404 217 S466 94 521 108 S596 111 640 54" />
          </svg>
        </div>
        <div className={s.copy}>
          <h3>Travel Design</h3>
          <p>Ваш индивидуальный маршрут. Подберём места, свяжем их удобными переездами и составим программу по дням с ориентиром по бюджету.</p>
          <a className={page.button} href="/start?format=route">Создать маршрут</a>
        </div>
      </article>
    </section>
    <Plans />
    <OtherServices />
  </div>;
}
