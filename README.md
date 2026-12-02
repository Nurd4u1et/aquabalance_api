# AquaBalance API

REST API для проекта AquaBalance: каталог из 161 вида (рыбы, растения, беспозвоночные) и симуляция аквариума.
Поиск, фильтры, сортировка и пагинация выполняются **на стороне API**.

## Запуск

```bash
npm install
cp .env.example .env   
npm start         
npm test     
```

### Переменные окружения

| Имя | По умолчанию | Назначение |
|---|---|---|
| `PORT` | `3000` | Порт сервера |
| `CORS_ORIGIN` | `*` | Разрешённые origin через запятую (поставь URL фронтенда на проде) |
| `LATENCY_MS` | `0` | Искусственная задержка каждого ответа (мс) |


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
  app.js                  
  server.js             
  data/rawSpecies.js       
  data/species.js          
  services/speciesService.js  
  services/simulationService.js 
  utils/http.js           
test/api.test.js          
```
