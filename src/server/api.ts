import { Hono } from 'hono';
import { samplePuzzle } from '../shared/puzzle.ts';
import type { DayStats } from '../shared/types.ts';

export const api = new Hono();

const sampleStats: DayStats = {
  date: samplePuzzle.date,
  totalSolves: 0,
  pathCounts: {},
  cellCounts: samplePuzzle.grid.map((row) => row.map(() => 0)),
};

api.get('/today', (context) => context.json(samplePuzzle));
api.post('/lock', (context) => context.json({ status: 'placeholder' }));
api.get('/stats', (context) => context.json(sampleStats));
