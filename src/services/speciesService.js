import { SPECIES, SPECIES_BY_ID } from '../data/species.js';
import { ApiError } from '../utils/http.js';

const SORT_FIELDS = {
  name: 'name',
  price: 'priceUsd',
  size: 'sizeCm',
  popularity: 'popularity',
  difficulty: 'difficultyRank',
  minLiters: 'minTankLiters',
  tempMin: 'tempMin',
};

const MAX_PAGE_SIZE = 50;
const DEFAULT_PAGE_SIZE = 12;

const ENUMS = {
  category: ['fish', 'invertebrate', 'amphibian', 'plant'],
  water: ['freshwater', 'brackish', 'saltwater'],
  temperament: ['peaceful', 'semi-aggressive', 'aggressive'],
  diet: ['omnivore', 'carnivore', 'herbivore', 'filter-feeder', 'photosynthesis'],
  difficulty: ['easy', 'medium', 'hard'],
};

function parseNumber(query, key, errors, { min = -Infinity, max = Infinity } = {}) {
  const raw = query[key];
  if (raw === undefined || raw === '') return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < min || n > max) {
    errors.push({ field: key, message: `must be a number between ${min} and ${max}` });
    return undefined;
  }
  return n;
}

function parseList(query, key, errors, allowed) {
  const raw = query[key];
  if (raw === undefined || raw === '') return undefined;
  const values = String(raw).split(',').map((v) => v.trim().toLowerCase()).filter(Boolean);
  if (allowed) {
    const bad = values.filter((v) => !allowed.includes(v));
    if (bad.length) {
      errors.push({ field: key, message: `unknown value(s): ${bad.join(', ')}. Allowed: ${allowed.join(', ')}` });
    }
  }
  return values;
}

/** Parse + validate query string. Throws 400 with a list of problems. */
export function parseListQuery(query) {
  const errors = [];

  const params = {
    q: query.q ? String(query.q).trim().toLowerCase() : undefined,
    category: parseList(query, 'category', errors, ENUMS.category),
    water: parseList(query, 'water', errors, ENUMS.water),
    temperament: parseList(query, 'temperament', errors, ENUMS.temperament),
    diet: parseList(query, 'diet', errors, ENUMS.diet),
    difficulty: parseList(query, 'difficulty', errors, ENUMS.difficulty),
    origin: parseList(query, 'origin', errors),
    temp: parseNumber(query, 'temp', errors, { min: 0, max: 40 }),
    ph: parseNumber(query, 'ph', errors, { min: 0, max: 14 }),
    minSize: parseNumber(query, 'minSize', errors, { min: 0 }),
    maxSize: parseNumber(query, 'maxSize', errors, { min: 0 }),
    maxPrice: parseNumber(query, 'maxPrice', errors, { min: 0 }),
    maxLiters: parseNumber(query, 'maxLiters', errors, { min: 0 }),
    sort: query.sort ? String(query.sort) : 'name',
    order: query.order ? String(query.order).toLowerCase() : 'asc',
    page: parseNumber(query, 'page', errors, { min: 1 }) ?? 1,
    pageSize: parseNumber(query, 'pageSize', errors, { min: 1, max: MAX_PAGE_SIZE }) ?? DEFAULT_PAGE_SIZE,
  };

  if (!SORT_FIELDS[params.sort]) {
    errors.push({ field: 'sort', message: `must be one of: ${Object.keys(SORT_FIELDS).join(', ')}` });
  }
  if (!['asc', 'desc'].includes(params.order)) {
    errors.push({ field: 'order', message: 'must be "asc" or "desc"' });
  }
  if (!Number.isInteger(params.page)) errors.push({ field: 'page', message: 'must be an integer' });
  if (!Number.isInteger(params.pageSize)) errors.push({ field: 'pageSize', message: 'must be an integer' });

  if (errors.length) throw new ApiError(400, 'INVALID_QUERY', 'Invalid query parameters', errors);
  return params;
}

function matches(s, p) {
  if (p.q) {
    const hay = `${s.name} ${s.latinName} ${s.origin} ${s.category} ${s.water}`.toLowerCase();
    if (!hay.includes(p.q)) return false;
  }
  if (p.category && !p.category.includes(s.category)) return false;
  if (p.water && !p.water.includes(s.water)) return false;
  if (p.temperament && !p.temperament.includes(s.temperament)) return false;
  if (p.diet && !p.diet.includes(s.diet)) return false;
  if (p.difficulty && !p.difficulty.includes(s.difficulty)) return false;
  if (p.origin && !p.origin.includes(s.origin.toLowerCase())) return false;
  // "temp" / "ph": species whose comfortable range contains the value
  if (p.temp !== undefined && (p.temp < s.tempMin || p.temp > s.tempMax)) return false;
  if (p.ph !== undefined && (p.ph < s.phMin || p.ph > s.phMax)) return false;
  if (p.minSize !== undefined && s.sizeCm < p.minSize) return false;
  if (p.maxSize !== undefined && s.sizeCm > p.maxSize) return false;
  if (p.maxPrice !== undefined && s.priceUsd > p.maxPrice) return false;
  if (p.maxLiters !== undefined && s.minTankLiters > p.maxLiters) return false; // fits a tank of that size
  return true;
}

export function listSpecies(params) {
  const field = SORT_FIELDS[params.sort];
  const dir = params.order === 'desc' ? -1 : 1;

  const filtered = SPECIES.filter((s) => matches(s, params)).sort((a, b) => {
    const av = a[field];
    const bv = b[field];
    const cmp = typeof av === 'string' ? av.localeCompare(bv) : av - bv;
    return cmp !== 0 ? cmp * dir : a.id - b.id; // stable tie-break
  });

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / params.pageSize));
  const start = (params.page - 1) * params.pageSize;
  const data = filtered.slice(start, start + params.pageSize);

  return {
    data,
    meta: {
      total,
      page: params.page,
      pageSize: params.pageSize,
      totalPages,
      hasNext: params.page < totalPages,
      hasPrev: params.page > 1 && total > 0,
      sort: params.sort,
      order: params.order,
    },
  };
}

export function getSpeciesById(rawId) {
  if (!/^\d+$/.test(String(rawId))) {
    throw new ApiError(400, 'INVALID_ID', 'Species id must be a positive integer');
  }
  const species = SPECIES_BY_ID.get(Number(rawId));
  if (!species) throw new ApiError(404, 'NOT_FOUND', `Species ${rawId} not found`);
  return species;
}

/** Up to 4 species of the same category + water whose temperature/pH ranges overlap the most. */
export function getRelated(species) {
  const overlap = (aLo, aHi, bLo, bHi) => Math.max(0, Math.min(aHi, bHi) - Math.max(aLo, bLo));
  return SPECIES.filter((s) => s.id !== species.id && s.category === species.category && s.water === species.water)
    .map((s) => ({
      s,
      score:
        overlap(species.tempMin, species.tempMax, s.tempMin, s.tempMax) +
        overlap(species.phMin, species.phMax, s.phMin, s.phMax) * 3,
    }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.s.id - b.s.id)
    .slice(0, 4)
    .map(({ s }) => ({ id: s.id, name: s.name, category: s.category, sizeCm: s.sizeCm, priceUsd: s.priceUsd }));
}

function countBy(key) {
  const map = new Map();
  for (const s of SPECIES) map.set(s[key], (map.get(s[key]) || 0) + 1);
  return [...map.entries()].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count);
}

export function getFacets() {
  const nums = (key) => SPECIES.map((s) => s[key]);
  return {
    total: SPECIES.length,
    category: countBy('category'),
    water: countBy('water'),
    temperament: countBy('temperament'),
    diet: countBy('diet'),
    difficulty: countBy('difficulty'),
    origin: countBy('origin'),
    ranges: {
      temp: { min: Math.min(...nums('tempMin')), max: Math.max(...nums('tempMax')) },
      ph: { min: Math.min(...nums('phMin')), max: Math.max(...nums('phMax')) },
      sizeCm: { min: Math.min(...nums('sizeCm')), max: Math.max(...nums('sizeCm')) },
      priceUsd: { min: Math.min(...nums('priceUsd')), max: Math.max(...nums('priceUsd')) },
      minTankLiters: { min: Math.min(...nums('minTankLiters')), max: Math.max(...nums('minTankLiters')) },
    },
  };
}
