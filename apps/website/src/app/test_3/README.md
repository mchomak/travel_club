# Фотографии эксперимента

Каждая глава ссылается на семантический ID в `content.json`. В `photos.json` запись с этим ID содержит `src`, `alt`, `caption`, `ratio` и `objectPosition`. Чтобы заменить любой кадр, добавьте файл в `public/website/assets/photos`, укажите его путь в `src` и обновите описание, подпись и положение. Для отображения нужно указать `sourceUrl`; для стока также сохраните `attribution` и ссылку на лицензию. Для собственных кадров укажите ссылку на подтверждение прав или источник. Отсутствие `src` или `sourceUrl` показывает содержательную заглушку.

Существующие кнопки редактирования привязаны к поддерживаемым слотам и сохраняют замену в отдельную IndexedDB `travel-club-test-3-photos`, не затрагивая главную. Замена через конфигурацию доступна для каждой главы. Стоковые изображения иллюстративны и не выдаются за фотографии поездки.


## Фотографии блока услуг test_3

Иллюстративные стоковые фотографии сохранены локально в `public/website/assets/photos`; они не выдаются за фотографии поездок Travel Club. Файлы загружены с уменьшением до 2000 px по ширине и кадрируются в интерфейсе через CSS. Все четыре опубликованы на Pexels как Free, условия: https://www.pexels.com/license/.

| Файл | Сюжет | Автор и источник |
| --- | --- | --- |
| `test3-37178122.jpg` | Стамбул | umut erdem, https://www.pexels.com/photo/historic-istanbul-skyline-with-mosques-and-bosphorus-37178122/ |
| `test3-36086093.jpg` | Средиземноморская прибрежная дорога | UMUT 🆁🅰🆆, https://www.pexels.com/photo/scenic-coastal-road-on-rocky-mediterranean-shoreline-36086093/ |
| `test3-4401167.jpg` | Аэропорт | Tiago Alvar, https://www.pexels.com/photo/terminal-at-airport-4401167/ |
| `test3-12900779.jpg` | Москва | Vitali Adutskevich, https://www.pexels.com/photo/river-in-moscow-12900779/ |
