# AquaBalance API

REST API для проекта AquaBalance: каталог из 161 вида (рыбы, растения, беспозвоночные) и симуляция аквариума.
Поиск, фильтры, сортировка и пагинация выполняются **на стороне API**.

## Запуск

```bash
npm install
cp .env.example .env   # необязательно
npm start              # http://localhost:3000
npm test               # 14 автотестов
```

### Переменные окружения

| Имя | По умолчанию | Назначение |
|---|---|---|
| `PORT` | `3000` | Порт сервера |
| `CORS_ORIGIN` | `*` | Разрешённые origin через запятую (поставь URL фронтенда на проде) |
| `LATENCY_MS` | `0` | Искусственная задержка каждого ответа (мс) |

Задержку можно задать и для одного запроса: `?delay=500` (максимум 3000). Удобно проверять loading-состояния и гонки запросов.

## Деплой

**Render (рекомендую):** New → Web Service → подключить репозиторий. Build: `npm install`, Start: `npm start`.
Добавь `CORS_ORIGIN` = URL твоего фронтенда. Бесплатный план «засыпает», первый запрос может идти ~30 с.

**Vercel:** в репозитории уже есть `api/index.js` и `vercel.json`, достаточно импортировать проект.

## Эндпоинты

### `GET /api/species`: список

| Параметр | Тип | Описание |
|---|---|---|
| `q` | string | Поиск по названию, латинскому названию, региону |
| `category` | список | `fish`, `invertebrate`, `amphibian`, `plant` |
| `water` | список | `freshwater`, `brackish`, `saltwater` |
| `temperament` | список | `peaceful`, `semi-aggressive`, `aggressive` |
| `diet` | список | `omnivore`, `carnivore`, `herbivore`, `filter-feeder`, `photosynthesis` |
| `difficulty` | список | `easy`, `medium`, `hard` |
| `origin` | список | Например `Asia,Africa` |
| `temp` | число | Вид, комфортный при этой температуре (°C) |
| `ph` | число | Вид, комфортный при этом pH |
| `minSize`, `maxSize` | число | Размер, см |
| `maxPrice` | число | Максимальная цена, USD |
| `maxLiters` | число | Вид помещается в аквариум такого объёма |
| `sort` | string | `name`, `price`, `size`, `popularity`, `difficulty`, `minLiters`, `tempMin` |
| `order` | string | `asc` / `desc` |
| `page` | int | Номер страницы, ≥ 1 (по умолчанию 1) |
| `pageSize` | int | 1–50 (по умолчанию 12) |

«Список» означает значения через запятую: `category=fish,plant`.

Пример: `/api/species?q=tetra&category=fish&water=freshwater&temp=25&sort=price&order=desc&page=1&pageSize=12`

Ответ:
```json
{
  "data": [ { "id": 1, "name": "Neon Tetra", "...": "..." } ],
  "meta": { "total": 8, "page": 1, "pageSize": 12, "totalPages": 1,
            "hasNext": false, "hasPrev": false, "sort": "price", "order": "desc" }
}
```
Пустой результат возвращает `200` с `data: []`. Неверные параметры возвращают `400`.

### `GET /api/species/:id`: детали

Возвращает все поля вида и `related` (до 4 похожих видов). `400`, если id не число, `404`, если вида нет.

### `GET /api/species/facets`

Значения и количества для фильтров (`category`, `water`, `temperament`, `diet`, `difficulty`, `origin`) и диапазоны (`temp`, `ph`, `sizeCm`, `priceUsd`, `minTankLiters`). Используй для построения панели фильтров.

### `POST /api/simulations/run`: симуляция аквариума

Запрос:
```json
{
  "tank":  { "volumeLiters": 100, "temperature": 24, "ph": 7, "filterLevel": 3, "waterType": "freshwater" },
  "stock": [ { "speciesId": 1, "quantity": 6 }, { "speciesId": 32, "quantity": 4 } ]
}
```
Ответ содержит: `score` (0–100), `grade` (A–F), `breakdown`, `stocking`, `issues[]` (`severity`, `code`, `message`, `speciesIds`), `recommendations[]`, `perSpecies[]` и `timeline[]` (8 недель: аммиак, нитриты, кислород, здоровье).

Ошибки валидации: `422` со списком `details`.

### Формат ошибок

```json
{ "error": { "code": "INVALID_QUERY", "message": "...", "details": [ { "field": "sort", "message": "..." } ] } }
```
Коды: `INVALID_QUERY` (400), `INVALID_ID` (400), `INVALID_JSON` (400), `NOT_FOUND` (404), `ROUTE_NOT_FOUND` (404), `VALIDATION_ERROR` (422).

## Модель `Species`

| Поле | Тип | Описание |
|---|---|---|
| `id` | number | Идентификатор |
| `name`, `latinName` | string | Название и латинское название |
| `category` | enum | `fish` / `invertebrate` / `amphibian` / `plant` |
| `water` | enum | `freshwater` / `brackish` / `saltwater` |
| `origin` | string | Регион происхождения |
| `tempMin`, `tempMax` | number | Комфортная температура, °C |
| `phMin`, `phMax` | number | Комфортный pH |
| `sizeCm` | number | Размер взрослой особи (у растений высота) |
| `temperament` | enum | `peaceful` / `semi-aggressive` / `aggressive` |
| `diet` | enum | `omnivore` / `carnivore` / `herbivore` / `filter-feeder` / `photosynthesis` |
| `difficulty`, `difficultyRank` | enum, 1–3 | Сложность ухода |
| `minTankLiters` | number | Минимальный объём, л |
| `minGroup` | number | Минимальный размер группы |
| `lifespanYears` | number \| null | Продолжительность жизни |
| `priceUsd` | number | Примерная цена |
| `popularity` | number | 30–100, детерминированный рейтинг |
| `description` | string | Сгенерированное описание |

## Как считается симуляция

Итоговый `score` = взвешенная сумма пяти показателей (каждый 0–100):

| Показатель | Вес | Формула |
|---|---|---|
| `temperature` | 20% | `100 − 20 × (°C вне диапазона вида)`, среднее по видам |
| `ph` | 20% | `100 − 50 × (единиц pH вне диапазона)` |
| `stocking` | 20% | нагрузка = Σ(размер × кол-во); ёмкость = `объём × 0.7 × (0.5 + 0.2 × фильтр)`; растения снижают нагрузку до 20%; при загрузке > 80% балл падает |
| `compatibility` | 25% | `100 − 30 × критичных − 10 × предупреждений` (хищничество, агрессия, повреждение растений) |
| `care` | 15% | объём аквариума и размер группы относительно потребностей вида |

Вид с неподходящим типом воды даёт `WATER_TYPE_MISMATCH` и ограничивает итог 20 баллами. Каждая критичная проблема снижает итог на 8 баллов (максимум 30) и ограничивает его 69 баллами.
`timeline` моделирует цикл азота: чем лучше фильтр, тем быстрее падают аммиак и нитриты.

## Структура

```
src/
  app.js                    Express-приложение, маршруты, обработка ошибок
  server.js                 Запуск
  data/rawSpecies.js        Датасет (161 вид)
  data/species.js           Сборка датасета + JSDoc-модель Species
  services/speciesService.js  Фильтры, сортировка, пагинация, facets
  services/simulationService.js  Симуляция (чистые функции)
  utils/http.js             ApiError, задержка, asyncHandler
test/api.test.js            14 тестов
```
