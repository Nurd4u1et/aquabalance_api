import { RAW_SPECIES } from './rawSpecies.js';

/**
 * @typedef {Object} Species
 * @property {number}  id               Unique numeric id (1..N)
 * @property {string}  name             Common name
 * @property {string}  latinName        Scientific name
 * @property {'fish'|'invertebrate'|'amphibian'|'plant'} category
 * @property {'freshwater'|'brackish'|'saltwater'} water
 * @property {string}  origin           Region of origin
 * @property {number}  tempMin          Min comfortable temperature, °C
 * @property {number}  tempMax          Max comfortable temperature, °C
 * @property {number}  phMin            Min pH
 * @property {number}  phMax            Max pH
 * @property {number}  sizeCm           Adult size (plants: height), cm
 * @property {'peaceful'|'semi-aggressive'|'aggressive'} temperament
 * @property {'omnivore'|'carnivore'|'herbivore'|'filter-feeder'|'photosynthesis'} diet
 * @property {'easy'|'medium'|'hard'} difficulty
 * @property {number}  difficultyRank   1 easy, 2 medium, 3 hard (for sorting)
 * @property {number}  minTankLiters    Minimum tank volume, litres
 * @property {number}  minGroup         Minimum group size (1 = can live alone)
 * @property {number|null} lifespanYears
 * @property {number}  priceUsd         Typical price per specimen, USD
 * @property {number}  popularity        1..100, deterministic pseudo-score
 * @property {string}  description      Generated short description
 */

const DIFFICULTY_RANK = { easy: 1, medium: 2, hard: 3 };

// Deterministic pseudo-random number (so data is identical on every start).
function seededRandom(seed) {
  let x = Math.sin(seed * 9301 + 49297) * 233280;
  x -= Math.floor(x);
  return x;
}

function describe(s) {
  const kind =
    s.category === 'plant'
      ? 'aquatic plant'
      : s.category === 'fish'
        ? `${s.temperament} ${s.water} fish`
        : s.category;
  const group = s.minGroup > 1 ? ` Keep in groups of ${s.minGroup}+.` : '';
  return (
    `${s.name} is a ${s.difficulty}-care ${kind} from ${s.origin}, ` +
    `growing to about ${s.sizeCm} cm. Thrives at ${s.tempMin}–${s.tempMax}°C ` +
    `and pH ${s.phMin}–${s.phMax}; needs at least ${s.minTankLiters} L.${group}`
  );
}

/** @type {Species[]} */
export const SPECIES = RAW_SPECIES.map((row, i) => {
  const [
    name, latinName, category, water, origin,
    tempMin, tempMax, phMin, phMax,
    sizeCm, temperament, diet, difficulty,
    minTankLiters, minGroup, lifespanYears, priceUsd,
  ] = row;

  const s = {
    id: i + 1,
    name, latinName, category, water, origin,
    tempMin, tempMax, phMin, phMax,
    sizeCm, temperament, diet, difficulty,
    difficultyRank: DIFFICULTY_RANK[difficulty],
    minTankLiters, minGroup, lifespanYears, priceUsd,
    popularity: Math.round(30 + seededRandom(i + 1) * 70),
  };
  s.description = describe(s);
  return s;
});

export const SPECIES_BY_ID = new Map(SPECIES.map((s) => [s.id, s]));
