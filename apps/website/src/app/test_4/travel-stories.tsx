import Image from "next/image";
import { EditableImage } from "./editable-image";
import photos from "../test_3/photos.json";
import s from "./travel-stories.module.css";
import page from "./experiment-home.module.css";

const stories = [
  {
    slug: "china", name: "Китай", year: "25", title: "С друзьями с севера на юг",
    slot: "archive-china", photo: photos["china.shanghai.panorama"],
    caption: "Шанхай после заката", detail: "china-suzhou-canals-stock.jpg",
    text: "Во Внутренней Монголии мы встретили китайский Новый год за столом в семье нашего друга Гуаньхуна. Впереди были пекинские хутуны, ночной поезд в Шанхай и день на каналах Сучжоу. Закончили путь на юге, у моря на острове Хайнань.",
    stops: ["Внутренняя Монголия", "Пекин", "Шанхай", "Сучжоу", "Санья"],
    path: "M85 58 L96 55 107 65 124 63 130 72 140 70 151 82 164 83 162 95 176 104 177 117 190 130 187 136 179 134 172 145 165 158 151 165 144 178 130 182 127 199 117 204",
  },
  {
    slug: "madagascar", name: "Мадагаскар", year: "25", title: "От баобабов до Индийского океана",
    slot: "archive-madagascar", photo: photos["madagascar.hero.baobabs"],
    caption: "Аллея баобабов на западе острова", detail: "test1-madagascar-canoe-3880179.jpg",
    text: "Из столицы мы отправились к баобабам на западном берегу. Потом снова пересекли остров, останавливаясь в горных городках и на шумных рынках. Дорога на восток закончилась у воды. Дальше до Сент-Мари добирались на лодке.",
    stops: ["Антананариву", "Анцирабе", "Западное побережье", "Фианаранцуа", "Сент-Мари", "Антананариву"],
    path: "M160 98 L153 110 147 125 130 116 122 120 103 110 89 116 77 127 86 137 103 134 123 143 129 157 137 174 154 184 167 177 175 151 185 128 182 116 198 85 210 66 206 54 191 64 191 78 175 90 160 98",
  },
  {
    slug: "thailand", name: "Таиланд", year: "26", title: "Между островами и большим городом",
    slot: "thailand-islands", photo: photos["thailand.hero.mask"],
    caption: "Побережье Самуи", detail: "bangkok-night.jpg",
    text: "За окном поезда на юг огни Бангкока сменились полями и джунглями. Потом был паром, почти три недели на Самуи и ночь полнолуния на Пхангане. Обратно летели через Шанхай и за одну пересадку успели увидеть город и ночью, и на рассвете.",
    stops: ["Пекин", "Бангкок", "Самуи", "Пханган", "Бангкок", "Шанхай"],
    path: "M149 36 L137 58 115 79 113 88 93 98 102 111 105 122 108 138 100 149 104 157 100 172 109 191 122 200 128 188 130 170 115 149 111 132 108 116 132 99 155 94 166 75 188 66",
  },
] as const;

export function TravelStories() {
  return <section id="field-notes" data-edition="4" data-revision="1" className={s.archive} aria-labelledby="archive-title">
    <div className={s.heading}>
      <h2 id="archive-title">Наши поездки.</h2>
      <a className={page.link} href="/archive">Весь архив</a>
    </div>
    {stories.map(story => <article id={`field-note-${story.slug}`} key={story.slug} data-country={story.slug}>
      <div className={s.spread}>
        <div className={s.title}>
          <h3>{story.name}<sup>’{story.year}</sup></h3>
          <p>{story.title}</p>
        </div>
        <figure className={s.figure}>
          <EditableImage className={s.photo} slotId={story.slot} background sizes="(max-width: 700px) 100vw, 52vw"
            source={{ src: story.photo.src, alt: story.photo.alt, position: story.photo.objectPosition }} />
          <Image className={s.inset} src={`/website/assets/photos/${story.detail}`} width={440} height={300} alt="" unoptimized />
          <svg className={s.track} viewBox="0 0 280 240" fill="none" aria-hidden="true">
            <path d={story.path} />
          </svg>
          <figcaption>{story.caption}</figcaption>
        </figure>
        <div className={s.copy}>
          <p>{story.text}</p>
          <ol aria-label="Маршрут">{story.stops.map((stop, i) => <li key={i}>{stop}</li>)}</ol>
          <a className={page.link} href={`/stories/${story.slug}`}>Читать дальше</a>
        </div>
      </div>
    </article>)}
  </section>;
}
