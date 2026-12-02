import { SPECIES_BY_ID } from '../data/species.js';
import { ApiError } from '../utils/http.js';

const clamp = (v, min = 0, max = 100) => Math.min(max, Math.max(min, v));
const round = (v, d = 0) => Math.round(v * 10 ** d) / 10 ** d;
const outside = (v, lo, hi) => (v < lo ? lo - v : v > hi ? v - hi : 0);
const isAnimal = (s) => s.category !== 'plant';

const WEIGHTS = { temperature: 0.2, ph: 0.2, stocking: 0.2, compatibility: 0.25, care: 0.15 };

/* ------------------------------------------------------------------ */
/* Validation                                                          */
/* ------------------------------------------------------------------ */
export function validateSimulationInput(body) {
  const errors = [];
  const tank = body?.tank;
  const stock = body?.stock;

  if (!tank || typeof tank !== 'object') {
    errors.push({ field: 'tank', message: 'is required' });
  } else {
    const num = (key, min, max) => {
      const v = Number(tank[key]);
      if (!Number.isFinite(v) || v < min || v > max) {
        errors.push({ field: `tank.${key}`, message: `must be a number between ${min} and ${max}` });
      }
    };
    num('volumeLiters', 5, 5000);
    num('temperature', 4, 35);
    num('ph', 4, 10);
    num('filterLevel', 1, 5);
    if (!['freshwater', 'brackish', 'saltwater'].includes(tank.waterType)) {
      errors.push({ field: 'tank.waterType', message: 'must be freshwater, brackish or saltwater' });
    }
  }

  if (!Array.isArray(stock) || stock.length === 0 || stock.length > 40) {
    errors.push({ field: 'stock', message: 'must be an array with 1 to 40 entries' });
  } else {
    stock.forEach((item, i) => {
      if (!Number.isInteger(item?.speciesId)) {
        errors.push({ field: `stock[${i}].speciesId`, message: 'must be an integer' });
      } else if (!SPECIES_BY_ID.has(item.speciesId)) {
        errors.push({ field: `stock[${i}].speciesId`, message: `species ${item.speciesId} does not exist` });
      }
      if (!Number.isInteger(item?.quantity) || item.quantity < 1 || item.quantity > 100) {
        errors.push({ field: `stock[${i}].quantity`, message: 'must be an integer between 1 and 100' });
      }
    });
  }

  if (errors.length) throw new ApiError(422, 'VALIDATION_ERROR', 'Invalid simulation input', errors);
}

/* ------------------------------------------------------------------ */
/* Simulation                                                          */
/* ------------------------------------------------------------------ */
export function runSimulation(body) {
  validateSimulationInput(body);

  const tank = {
    volumeLiters: Number(body.tank.volumeLiters),
    temperature: Number(body.tank.temperature),
    ph: Number(body.tank.ph),
    filterLevel: Number(body.tank.filterLevel),
    waterType: body.tank.waterType,
  };

  // Merge duplicates of the same species.
  const merged = new Map();
  for (const { speciesId, quantity } of body.stock) {
    merged.set(speciesId, (merged.get(speciesId) || 0) + quantity);
  }
  const stock = [...merged.entries()].map(([id, quantity]) => ({ species: SPECIES_BY_ID.get(id), quantity }));

  const issues = [];
  const addIssue = (severity, code, message, speciesIds = []) =>
    issues.push({ severity, code, message, speciesIds });

  /* ---- 1. Per-species temperature / pH / water type ---- */
  const perSpecies = stock.map(({ species: s, quantity }) => {
    const waterMismatch = s.water !== tank.waterType;
    const dT = outside(tank.temperature, s.tempMin, s.tempMax);
    const dPh = outside(tank.ph, s.phMin, s.phMax);

    const tempScore = waterMismatch ? 0 : clamp(100 - dT * 20);
    const phScore = waterMismatch ? 0 : clamp(100 - dPh * 50);

    if (waterMismatch) {
      addIssue('critical', 'WATER_TYPE_MISMATCH',
        `${s.name} needs ${s.water} water but the tank is ${tank.waterType}.`, [s.id]);
    } else {
      if (dT > 0) {
        addIssue(dT > 3 ? 'critical' : 'warning', 'TEMP_OUT_OF_RANGE',
          `${s.name}: tank is ${tank.temperature}°C, preferred ${s.tempMin}–${s.tempMax}°C.`, [s.id]);
      }
      if (dPh > 0) {
        addIssue(dPh > 0.5 ? 'critical' : 'warning', 'PH_OUT_OF_RANGE',
          `${s.name}: tank pH is ${tank.ph}, preferred ${s.phMin}–${s.phMax}.`, [s.id]);
      }
    }

    // Space + group needs
    const volumeScore = clamp((100 * tank.volumeLiters) / s.minTankLiters);
    if (tank.volumeLiters < s.minTankLiters) {
      addIssue(tank.volumeLiters < s.minTankLiters * 0.7 ? 'critical' : 'warning', 'TANK_TOO_SMALL',
        `${s.name} needs at least ${s.minTankLiters} L (tank is ${tank.volumeLiters} L).`, [s.id]);
    }
    let groupScore = 100;
    if (s.minGroup > 1 && quantity < s.minGroup) {
      groupScore = clamp(100 - ((s.minGroup - quantity) / s.minGroup) * 70);
      addIssue('warning', 'GROUP_TOO_SMALL',
        `${s.name} is happiest in groups of ${s.minGroup}+ (you have ${quantity}).`, [s.id]);
    }
    if (s.temperament === 'aggressive' && quantity > 1 && s.minGroup === 1 && tank.volumeLiters < s.minTankLiters * 2) {
      groupScore = Math.min(groupScore, 40);
      addIssue('warning', 'TERRITORIAL_CONFLICT',
        `Several ${s.name} need ~${s.minTankLiters * 2} L+ to avoid territorial fights.`, [s.id]);
    }

    const weight = s.category === 'plant' ? 1 : quantity;
    return {
      speciesId: s.id,
      name: s.name,
      category: s.category,
      quantity,
      tempScore: round(tempScore),
      phScore: round(phScore),
      careScore: round((volumeScore + groupScore) / 2),
      verdict: waterMismatch ? 'incompatible' : Math.min(tempScore, phScore) >= 80 ? 'good' : Math.min(tempScore, phScore) >= 40 ? 'stressed' : 'at-risk',
      _weight: weight,
    };
  });

  const wavg = (key) => {
    const totalW = perSpecies.reduce((a, p) => a + p._weight, 0);
    return perSpecies.reduce((a, p) => a + p[key] * p._weight, 0) / totalW;
  };
  const temperatureScore = wavg('tempScore');
  const phScoreTotal = wavg('phScore');
  const careScore = wavg('careScore');

  /* ---- 2. Stocking (bio-load) ---- */
  let loadCm = 0;
  let plantCount = 0;
  for (const { species: s, quantity } of stock) {
    if (s.category === 'plant') plantCount += quantity;
    else loadCm += s.sizeCm * quantity * (s.category === 'invertebrate' ? 0.5 : 1);
  }
  const plantBonus = Math.min(0.2, plantCount * 0.02);
  const effectiveLoad = loadCm * (1 - plantBonus);
  const capacityCm = tank.volumeLiters * 0.7 * (0.5 + 0.2 * tank.filterLevel);
  const ratio = loadCm === 0 ? 0 : effectiveLoad / capacityCm;
  const stockingScore = ratio <= 0.8 ? 100 : clamp(100 - (ratio - 0.8) * 200);

  if (ratio > 1) {
    addIssue(ratio > 1.3 ? 'critical' : 'warning', 'OVERSTOCKED',
      `Tank is ${Math.round(ratio * 100)}% stocked. Remove animals, add plants or upgrade the filter.`);
  }

  /* ---- 3. Compatibility between species ---- */
  const compatIssues = [];
  const hasPlants = plantCount > 0;
  const animals = stock.filter(({ species }) => isAnimal(species));
  const seen = new Set();
  const addCompat = (severity, code, message, ids) => {
    const key = `${code}:${[...ids].sort().join('-')}`;
    if (seen.has(key)) return;
    seen.add(key);
    compatIssues.push({ severity, code, message, speciesIds: ids });
  };

  for (const { species: a } of animals) {
    for (const { species: b } of animals) {
      if (a.id === b.id) continue;
      const predator = a.category === 'fish' && (a.diet === 'carnivore' || a.temperament === 'aggressive');
      if (predator && a.sizeCm >= b.sizeCm * 3) {
        addCompat('critical', 'PREDATION_RISK', `${a.name} will likely eat ${b.name}.`, [a.id, b.id]);
      } else if (a.temperament === 'aggressive' && b.temperament === 'peaceful' && b.category === 'fish') {
        addCompat('warning', 'AGGRESSION', `${a.name} may bully peaceful ${b.name}.`, [a.id, b.id]);
      } else if (a.temperament === 'semi-aggressive' && b.temperament === 'peaceful' && a.sizeCm >= b.sizeCm * 2 && b.category === 'fish') {
        addCompat('warning', 'NIPPING_RISK', `${a.name} may harass smaller ${b.name}.`, [a.id, b.id]);
      }
    }
  }
  if (hasPlants) {
    for (const { species: s } of animals) {
      if (s.category === 'fish' && s.diet === 'herbivore' && s.sizeCm >= 8) {
        addCompat('warning', 'PLANT_DAMAGE', `${s.name} tends to eat or uproot plants.`, [s.id]);
      }
    }
  }
  compatIssues.forEach((i) => issues.push(i));
  const compatScore = clamp(
    100 - 30 * compatIssues.filter((i) => i.severity === 'critical').length
        - 10 * compatIssues.filter((i) => i.severity === 'warning').length,
  );

  /* ---- 4. Overall score ---- */
  const breakdown = {
    temperature: round(temperatureScore),
    ph: round(phScoreTotal),
    stocking: round(stockingScore),
    compatibility: round(compatScore),
    care: round(careScore),
  };
  let score = Object.entries(WEIGHTS).reduce((acc, [k, w]) => acc + breakdown[k] * w, 0);
  // Critical problems drag the score down and cap the grade (a tank with a predator
  // that eats its tank mates must never look "healthy").
  const criticalCount = issues.filter((i) => i.severity === 'critical').length;
  if (criticalCount > 0) score = Math.min(score - Math.min(30, criticalCount * 8), 69);
  if (issues.some((i) => i.code === 'WATER_TYPE_MISMATCH')) score = Math.min(score, 20);
  score = round(clamp(score));
  const grade = score >= 85 ? 'A' : score >= 70 ? 'B' : score >= 50 ? 'C' : score >= 30 ? 'D' : 'F';

  /* ---- 5. 8-week timeline (nitrogen cycle model) ---- */
  const cycleWeeks = 6 - tank.filterLevel * 0.6; // better filter => faster cycle (5.4 .. 3 weeks)
  const timeline = Array.from({ length: 8 }, (_, idx) => {
    const week = idx + 1;
    const cycle = Math.min(1, week / cycleWeeks);
    const ammonia = ratio * 0.9 * (1 - cycle) + ratio * 0.05;
    const nitrite = ratio * 0.6 * Math.sin(Math.PI * Math.min(1, week / (cycleWeeks * 1.2)));
    const oxygen = clamp(100 - ratio * 20 - Math.max(0, tank.temperature - 26) * 3 + plantBonus * 50);
    const health = clamp(score - ammonia * 25 - nitrite * 15 - Math.max(0, 80 - oxygen) * 0.3);
    return {
      week,
      ammoniaPpm: round(ammonia, 2),
      nitritePpm: round(nitrite, 2),
      oxygenPct: round(oxygen),
      health: round(health),
    };
  });

  /* ---- 6. Recommendations ---- */
  const recommendations = [];
  const has = (code) => issues.some((i) => i.code === code);
  if (has('WATER_TYPE_MISMATCH')) recommendations.push('Remove species that do not match the tank water type.');
  if (has('TEMP_OUT_OF_RANGE')) recommendations.push('Adjust the heater, or choose species that share a temperature range.');
  if (has('PH_OUT_OF_RANGE')) recommendations.push('Correct the pH or pick species suited to the current pH.');
  if (has('OVERSTOCKED')) recommendations.push('Reduce stock, add live plants or upgrade the filter level.');
  if (has('TANK_TOO_SMALL')) recommendations.push('Use a larger tank or remove species with high space needs.');
  if (has('GROUP_TOO_SMALL')) recommendations.push('Increase the group size of schooling species.');
  if (has('PREDATION_RISK') || has('AGGRESSION') || has('NIPPING_RISK')) recommendations.push('Separate aggressive or predatory species from small peaceful ones.');
  if (has('PLANT_DAMAGE')) recommendations.push('Use hardy plants (Anubias, Java Fern) or remove plant-eating fish.');
  if (!issues.length) recommendations.push('Great setup! Keep up regular water changes and monitoring.');

  const order = { critical: 0, warning: 1 };
  issues.sort((a, b) => order[a.severity] - order[b.severity]);

  return {
    score,
    grade,
    breakdown,
    stocking: {
      loadCm: round(loadCm, 1),
      effectiveLoadCm: round(effectiveLoad, 1),
      capacityCm: round(capacityCm, 1),
      ratio: round(ratio, 2),
      plantBonusPct: round(plantBonus * 100),
    },
    issues,
    recommendations,
    perSpecies: perSpecies.map(({ _weight, ...rest }) => rest),
    timeline,
  };
}
