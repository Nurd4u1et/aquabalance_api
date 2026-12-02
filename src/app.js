import express from 'express';
import cors from 'cors';
import { ApiError, asyncHandler, sleep } from './utils/http.js';
import {
  parseListQuery,
  listSpecies,
  getSpeciesById,
  getRelated,
  getFacets,
} from './services/speciesService.js';
import { runSimulation } from './services/simulationService.js';

const app = express();

const origins = (process.env.CORS_ORIGIN || '*').split(',').map((o) => o.trim());
app.use(cors({ origin: origins.includes('*') ? '*' : origins }));
app.use(express.json({ limit: '100kb' }));

app.get('/', (_req, res) => {
  res.json({
    name: 'AquaBalance API',
    version: '1.0.0',
    endpoints: [
      'GET /api/health',
      'GET /api/species',
      'GET /api/species/facets',
      'GET /api/species/:id',
      'POST /api/simulations/run',
    ],
  });
});

app.get('/api/health', (_req, res) => res.json({ status: 'ok', time: new Date().toISOString() }));

// NOTE: /facets must be registered before /:id
app.get('/api/species/facets', asyncHandler(async (req, res) => {
  await sleep(req);
  res.json(getFacets());
}));

app.get('/api/species', asyncHandler(async (req, res) => {
  await sleep(req);
  res.json(listSpecies(parseListQuery(req.query)));
}));

app.get('/api/species/:id', asyncHandler(async (req, res) => {
  await sleep(req);
  const species = getSpeciesById(req.params.id);
  res.json({ data: { ...species, related: getRelated(species) } });
}));

app.post('/api/simulations/run', asyncHandler(async (req, res) => {
  await sleep(req);
  res.json({ data: runSimulation(req.body) });
}));

app.use((req, _res, next) => next(new ApiError(404, 'ROUTE_NOT_FOUND', `Route ${req.method} ${req.path} not found`)));

app.use((err, _req, res, _next) => {
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: { code: 'INVALID_JSON', message: 'Request body is not valid JSON' } });
  }
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({
    error: {
      code: err.code || 'INTERNAL_ERROR',
      message: status >= 500 ? 'Internal server error' : err.message,
      ...(err.details ? { details: err.details } : {}),
    },
  });
});

export default app;
