# Obsidian V2 · аудит 14.12.2026

База main 452ecec89e0901cd3f8cd514fdd205c791a41cde. Сценарий гостя — найти тайтл и перейти к доступной серии. Исходник 33 link stylesheet / 74 script src, после npm run build 23 / 72. На komianime.online в новом Chrome за DOMContentLoaded + 3,5 с получено 22 stylesheet и 70 script (включая внешние). Это выборка ответов, не бюджет запросов. В production CSS 3744 !important, в его вложенном bundle 2906, в отдельном watch 1234.

## Карта ответственности

| Зона | Разметка и состояние | Каскад |
|---|---|---|
| Навигация и кошелёк | index.html, mobile-nav.js, anicoin.js | komi-icon-rail, komi-catalog-surfaces, komi-bottom-nav |
| Кнопки, поля, окна | static-ui-events, accessibility, mobile-bottom-sheets | komi-theme, komi-pill-system, auth-dialog, mobile-bottom-sheets |
| Первый кадр и загрузка | komi-home-boot, app-main, hero-hd-art | guards index, komi-hero-senku, home-cinema, komi-theme |
| Карточки, поиск, фильтры | renderCard в app-main, home-discovery, home-release-shelves, hybrid-search | home-discovery, community-search, komi-catalog-surfaces, komi-mobile |
| Тайтл и серии | anime-details, player-core/runtime/ux, React CustomAnimePlayer, cinema-layout-v3 | komi-title-obsidian, komi-journey, komi-watch-compact-v6 |
| Сообщество | app-main, profile-premium, friend-party, watch-party | profile-premium-mono, profile-studio, friends-obsidian, party-obsidian |
| Предметы | komi-shop-v3, komi-collection, komi-collect-motion | komi-shop-v5/v6-goods, komi-collection, cards-obsidian |

## Дефекты и риски до правок

Снимки в архиве отчёта. Статические замечания проверяются по исходникам.

| P | Маршрут, экран | Воспроизведение и причина | Снимок |
|---|---|---|---|
| P1 | /catalog 320×768 | Отключить API, открыть каталог. Огромный заголовок в три строки и небольшая кнопка повтора. Состояние ошибки наследует типографику страницы | before/catalog320.jpg |
| P2 | / 320×768 | Отключить API, дождаться ленты. Низкий контраст подписи, тесная строка вкладок рядом с жанрами | before/home320.jpg |
| P2 | /shop 1366×768 | Открыть витрину гостем. Отступ между шапкой и названием больше 80 px, несколько плотных рядов фильтров | before/shop1366.jpg |
| P2 | /profile 320×768 | Открыть гостем. Крупный заголовок и разная геометрия действий по сравнению с главной | before/profile320.jpg |
| P2 | / 1366×768 | Сопоставить DESIGN.md с главной. Описана боковая навигация, работает горизонтальная. Локальные палитры расходятся с komi-theme | live/komianime.online1366.jpg |
| P2 | просмотр, короткий desktop | В CSS остаток ширины отдаётся 1fr списка, без верхней границы. Проверять в просмотре 1366×768 | статический риск |
| P1 | CI | push main не запускает komi-v8-regression и komi-v8-lighthouse | YAML |

## Референсы, Chrome 1366×768

AnimeOn сочетает крупный заголовок с короткой строкой фактов и двумя действиями. У Komi стоит сохранить более быстрый доступ к свежим сериям. AniList объясняет списки группами возможностей, Netflix выделяет одно действие над артом. Это гостевые экраны. На Senku первый экран перекрыт объявлением, на Crunchyroll показана проверка доступа. Сравнение личных кабинетов и защищённых плееров не подтверждено.
