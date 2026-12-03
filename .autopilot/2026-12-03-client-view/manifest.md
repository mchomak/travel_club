# Requirements manifest

| ID | Brief quotation | Status | Specification |
|---|---|---|---|
| R001 | # PROMPT ДЛЯ CODEX --- ДОРАБОТКА КЛИЕНТСКОГО ВИДА ПОЕЗДКИ TRAVEL CLUB | in-spec | spec.md and verbatim brief |
| R002 | ## Цель задачи | in-spec | spec.md and verbatim brief |
| R003 | # 1. Обязательный порядок работы | in-spec | spec.md and verbatim brief |
| R004 | ## 1.1. Изучи предыдущие решения и текущий код | in-spec | spec.md and verbatim brief |
| R005 | ## 1.2. Главный принцип реализации | in-spec | spec.md and verbatim brief |
| R006 | -   Сохраняй текущую структуру поездки и существующую модель данных. | in-spec | spec.md and verbatim brief |
| R007 | -   Не добавляй новые поля без необходимости. | in-spec | spec.md and verbatim brief |
| R008 | -   Не выдумывай данные, координаты, ссылки, время, часовые пояса, | in-spec | spec.md and verbatim brief |
| R009 | -   Не подменяй реальные данные демонстрационным контентом. | in-spec | spec.md and verbatim brief |
| R010 | -   Не меняй клиентскую бизнес-логику поездки без прямой необходимости. | in-spec | spec.md and verbatim brief |
| R011 | -   Не проводи массовый рефакторинг несвязанных компонентов. | in-spec | spec.md and verbatim brief |
| R012 | -   Если общий компонент используется и в редакторе, и в клиентской | in-spec | spec.md and verbatim brief |
| R013 | # 2. Обложка поездки --- ориентир на референс «Боливия» | in-spec | spec.md and verbatim brief |
| R014 | ## 2.1. Целевой вид | in-spec | spec.md and verbatim brief |
| R015 | -   широкое качественное изображение страны/города в качестве фонового | in-spec | spec.md and verbatim brief |
| R016 | -   фотография занимает всю площадь hero-блока; | in-spec | spec.md and verbatim brief |
| R017 | -   поверх фотографии --- аккуратное затемнение или градиент, | in-spec | spec.md and verbatim brief |
| R018 | -   название путешествия крупным выразительным шрифтом; | in-spec | spec.md and verbatim brief |
| R019 | -   короткое описание направления; | in-spec | spec.md and verbatim brief |
| R020 | -   компактный ряд метаданных: даты, продолжительность, количество | in-spec | spec.md and verbatim brief |
| R021 | -   существующие действия/ссылки на программу и материалы поездки, если | in-spec | spec.md and verbatim brief |
| R022 | ## 2.2. Источник изображения и fallback | in-spec | spec.md and verbatim brief |
| R023 | # 3. Устранить дублирование ссылок на места | in-spec | spec.md and verbatim brief |
| R024 | ## 3.1. Разделить ссылки по назначению | in-spec | spec.md and verbatim brief |
| R025 | ## 3.2. Логика обработки | in-spec | spec.md and verbatim brief |
| R026 | -   Если ссылка является ссылкой на ту же географическую точку, которая | in-spec | spec.md and verbatim brief |
| R027 | -   Если место имеет валидные координаты, отображать одну ссылку на него | in-spec | spec.md and verbatim brief |
| R028 | -   Если координат нет, не создавать фиктивную точку и не показывать | in-spec | spec.md and verbatim brief |
| R029 | -   Не удалять из данных полезные внешние ссылки, которые не дублируют | in-spec | spec.md and verbatim brief |
| R030 | -   Не удалять ссылки на официальные сайты, билеты, бронирования и | in-spec | spec.md and verbatim brief |
| R031 | -   Не определять тип ссылки только по её текстовому названию, если | in-spec | spec.md and verbatim brief |
| R032 | -   При проверке ссылок учитывать распространённые варианты Google Maps | in-spec | spec.md and verbatim brief |
| R033 | # 4. Компактное и понятное отображение времени, даты и часового пояса | in-spec | spec.md and verbatim brief |
| R034 | ## 4.1. Обычные события | in-spec | spec.md and verbatim brief |
| R035 | ## 4.2. Перелёты и другие события с разными часовыми поясами | in-spec | spec.md and verbatim brief |
| R036 | -   код/название аэропорта отправления; | in-spec | spec.md and verbatim brief |
| R037 | -   город отправления; | in-spec | spec.md and verbatim brief |
| R038 | -   локальные дата и время отправления; | in-spec | spec.md and verbatim brief |
| R039 | -   компактное обозначение часового пояса отправления; | in-spec | spec.md and verbatim brief |
| R040 | -   визуальный разделитель/стрелка маршрута; | in-spec | spec.md and verbatim brief |
| R041 | -   код/название аэропорта прибытия; | in-spec | spec.md and verbatim brief |
| R042 | -   город прибытия; | in-spec | spec.md and verbatim brief |
| R043 | -   локальные дата и время прибытия; | in-spec | spec.md and verbatim brief |
| R044 | -   компактное обозначение часового пояса прибытия. | in-spec | spec.md and verbatim brief |
| R045 | ### Правила корректности | in-spec | spec.md and verbatim brief |
| R046 | -   Время отправления отображать в локальном времени места отправления. | in-spec | spec.md and verbatim brief |
| R047 | -   Время прибытия отображать в локальном времени места прибытия. | in-spec | spec.md and verbatim brief |
| R048 | -   Если поездка пересекает полночь, корректно показывать разные даты. | in-spec | spec.md and verbatim brief |
| R049 | -   Часовой пояс должен относиться к соответствующему аэропорту/городу, | in-spec | spec.md and verbatim brief |
| R050 | -   Не менять исходные timestamp/значения события ради визуального | in-spec | spec.md and verbatim brief |
| R051 | -   Не пересчитывать время повторно, если оно уже хранится в локальном | in-spec | spec.md and verbatim brief |
| R052 | -   Изучи текущую модель: не допусти двойного применения часового | in-spec | spec.md and verbatim brief |
| R053 | -   Если часовой пояс или код аэропорта неизвестен, не придумывай его. | in-spec | spec.md and verbatim brief |
| R054 | -   Не допускать переноса времени, даты и часового пояса на множество | in-spec | spec.md and verbatim brief |
| R055 | ## 4.3. Адаптивность | in-spec | spec.md and verbatim brief |
| R056 | -   На desktop блок отправления/прибытия должен оставаться компактным и | in-spec | spec.md and verbatim brief |
| R057 | -   На планшете допускается более плотная компоновка, но дата и время | in-spec | spec.md and verbatim brief |
| R058 | -   На узком мобильном экране разрешается аккуратно перестроить | in-spec | spec.md and verbatim brief |
| R059 | -   Не допускать горизонтального переполнения карточек и обрезания | in-spec | spec.md and verbatim brief |
| R060 | # 5. Описание и «Важная информация» в карточках событий | in-spec | spec.md and verbatim brief |
| R061 | ## 5.1. Описание события | in-spec | spec.md and verbatim brief |
| R062 | -   Если описание занимает **до двух строк включительно**, показывать | in-spec | spec.md and verbatim brief |
| R063 | -   Если описание длиннее двух строк, в исходном состоянии показывать | in-spec | spec.md and verbatim brief |
| R064 | -   Для длинного описания добавлять компактную кнопку/ссылку раскрытия, | in-spec | spec.md and verbatim brief |
| R065 | -   После раскрытия показывать весь текст. | in-spec | spec.md and verbatim brief |
| R066 | -   Предусмотреть обратное сворачивание --- «Свернуть». | in-spec | spec.md and verbatim brief |
| R067 | -   Если описание пустое, не выводить пустой контейнер или заглушку. | in-spec | spec.md and verbatim brief |
| R068 | ## 5.2. Важная информация | in-spec | spec.md and verbatim brief |
| R069 | # 6. Длинные страницы и большое количество событий | in-spec | spec.md and verbatim brief |
| R070 | # 7. Раздел «Полезные ссылки» | in-spec | spec.md and verbatim brief |
| R071 | ## 7.1. Структура категорий | in-spec | spec.md and verbatim brief |
| R072 | ## 7.2. Внешний вид категорий | in-spec | spec.md and verbatim brief |
| R073 | -   иконка категории; | in-spec | spec.md and verbatim brief |
| R074 | -   название; | in-spec | spec.md and verbatim brief |
| R075 | -   компактный счётчик ссылок, например «3 ссылки»; | in-spec | spec.md and verbatim brief |
| R076 | -   индикатор раскрытия/сворачивания; | in-spec | spec.md and verbatim brief |
| R077 | -   при раскрытии --- список ресурсов. | in-spec | spec.md and verbatim brief |
| R078 | ## 7.3. Содержимое одной ссылки | in-spec | spec.md and verbatim brief |
| R079 | ## 7.4. Счётчики и пустые состояния | in-spec | spec.md and verbatim brief |
| R080 | -   Количество ссылок в категории рассчитывать по фактическим | in-spec | spec.md and verbatim brief |
| R081 | -   Не показывать категорию, если в ней нет ссылок, если только текущая | in-spec | spec.md and verbatim brief |
| R082 | -   Не показывать счётчик, не соответствующий реальному количеству. | in-spec | spec.md and verbatim brief |
| R083 | -   Если полезных ссылок вообще нет, не выводить пустой декоративный | in-spec | spec.md and verbatim brief |
| R084 | -   Не дублировать одну ссылку в нескольких категориях без явной | in-spec | spec.md and verbatim brief |
| R085 | # 8. Карта дня --- убрать технические показатели и запретить сворачивание | in-spec | spec.md and verbatim brief |
| R086 | ## Требуемое поведение | in-spec | spec.md and verbatim brief |
| R087 | -   Заголовок карты должен быть просто **«Карта дня»**. | in-spec | spec.md and verbatim brief |
| R088 | -   Не показывать клиенту количество точек, отрезков, статус расчёта, | in-spec | spec.md and verbatim brief |
| R089 | -   Карта должна быть **всегда видимой и не сворачиваемой**. | in-spec | spec.md and verbatim brief |
| R090 | -   Убрать кнопку/стрелку сворачивания карты и состояние collapsed, если | in-spec | spec.md and verbatim brief |
| R091 | -   Сохранить текущую карту, зум-контролы, маркеры, подписи и атрибуцию | in-spec | spec.md and verbatim brief |
| R092 | -   Сохранить корректную адаптивную высоту карты. | in-spec | spec.md and verbatim brief |
| R093 | -   Если для дня нет географических точек, не создавать фиктивные | in-spec | spec.md and verbatim brief |
| R094 | -   Не переносить технические сообщения редактора в клиентскую версию. | in-spec | spec.md and verbatim brief |
| R095 | # 9. Цвет, типографика и общая визуальная согласованность | in-spec | spec.md and verbatim brief |
| R096 | # 10. Что нельзя менять | in-spec | spec.md and verbatim brief |
| R097 | -   переработку внутреннего конструктора; | in-spec | spec.md and verbatim brief |
| R098 | -   изменение бокового меню и календаря редактора; | in-spec | spec.md and verbatim brief |
| R099 | -   изменение внутренней карты и списка трансферов; | in-spec | spec.md and verbatim brief |
| R100 | -   изменение внутреннего блока проверки мест; | in-spec | spec.md and verbatim brief |
| R101 | -   реализацию сворачиваемых дней и объединения событий; | in-spec | spec.md and verbatim brief |
| R102 | -   изменение состава услуг, финансовой логики или себестоимости; | in-spec | spec.md and verbatim brief |
| R103 | -   изменение GPT-генерации маршрутов, если это не требуется для | in-spec | spec.md and verbatim brief |
| R104 | -   добавление новых обязательных полей поездки без необходимости; | in-spec | spec.md and verbatim brief |
| R105 | -   замену картографической библиотеки; | in-spec | spec.md and verbatim brief |
| R106 | -   массовый рефакторинг несвязанных страниц. | in-spec | spec.md and verbatim brief |
| R107 | # 11. Проверки и критерии приёмки | in-spec | spec.md and verbatim brief |
| R108 | ## 11.1. Обложка | in-spec | spec.md and verbatim brief |
| R109 | -   Отображается фотография, относящаяся к направлению поездки. | in-spec | spec.md and verbatim brief |
| R110 | -   Заголовок и метаданные читаемы на фотографии. | in-spec | spec.md and verbatim brief |
| R111 | -   Затемнение не скрывает изображение чрезмерно. | in-spec | spec.md and verbatim brief |
| R112 | -   Нет случайного/битого изображения. | in-spec | spec.md and verbatim brief |
| R113 | -   Fallback работает, если изображения нет. | in-spec | spec.md and verbatim brief |
| R114 | -   На desktop и мобильном экране композиция остаётся аккуратной. | in-spec | spec.md and verbatim brief |
| R115 | ## 11.2. Ссылки на места | in-spec | spec.md and verbatim brief |
| R116 | ## 11.3. Время и часовые пояса | in-spec | spec.md and verbatim brief |
| R117 | ## 11.4. Описание и важная информация | in-spec | spec.md and verbatim brief |
| R118 | ## 11.5. Полезные ссылки | in-spec | spec.md and verbatim brief |
| R119 | ## 11.6. Карта | in-spec | spec.md and verbatim brief |
| R120 | -   Заголовок --- только «Карта дня». | in-spec | spec.md and verbatim brief |
| R121 | -   Нет счётчиков точек и отрезков. | in-spec | spec.md and verbatim brief |
| R122 | -   Нет технических статусов. | in-spec | spec.md and verbatim brief |
| R123 | -   Карта не сворачивается. | in-spec | spec.md and verbatim brief |
| R124 | -   Зум и маркеры продолжают работать. | in-spec | spec.md and verbatim brief |
| R125 | -   Атрибуция карты сохранена. | in-spec | spec.md and verbatim brief |
| R126 | -   Пустой день обрабатывается корректно. | in-spec | spec.md and verbatim brief |
| R127 | ## 11.7. Регрессия | in-spec | spec.md and verbatim brief |
| R128 | # 12. Технические требования | in-spec | spec.md and verbatim brief |
| R129 | # 13. Итоговый отчёт | in-spec | spec.md and verbatim brief |
| R130 | ## A. Что изучено | in-spec | spec.md and verbatim brief |
| R131 | -   Какие компоненты формируют клиентскую страницу. | in-spec | spec.md and verbatim brief |
| R132 | -   Где находятся данные обложки, мест, событий, ссылок и часовых | in-spec | spec.md and verbatim brief |
| R133 | -   Какие предыдущие решения/аудиты были использованы. | in-spec | spec.md and verbatim brief |
| R134 | -   Какие выводы подтвердились и какие оказались устаревшими. | in-spec | spec.md and verbatim brief |
| R135 | ## B. Что реализовано | in-spec | spec.md and verbatim brief |
| R136 | ## C. Изменённые файлы | in-spec | spec.md and verbatim brief |
| R137 | ## D. Данные и совместимость | in-spec | spec.md and verbatim brief |
| R138 | -   Менялась ли модель данных. | in-spec | spec.md and verbatim brief |
| R139 | -   Были ли миграции. | in-spec | spec.md and verbatim brief |
| R140 | -   Почему они потребовались или почему удалось обойтись без них. | in-spec | spec.md and verbatim brief |
| R141 | -   Подтверждена ли совместимость старых поездок. | in-spec | spec.md and verbatim brief |
| R142 | ## E. Проверки | in-spec | spec.md and verbatim brief |
| R143 | ## F. Остаточные ограничения | in-spec | spec.md and verbatim brief |
| R144 | ## Финальное правило | in-spec | spec.md and verbatim brief |
