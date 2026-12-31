import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { budgetRoutes } from './budget.ts';
import { closingRoutes } from './closing.ts';
import { conditionsRoutes } from './conditions.ts';
import { coreRoutes } from './core.ts';
import { deadlinesRoutes } from './deadlines.ts';
import { importsRoutes } from './imports.ts';
import { incomesRoutes } from './incomes.ts';
import { inventoryRoutes } from './inventory.ts';
import { plansRoutes } from './plans.ts';
import { projectsRoutes } from './projects.ts';
import { proofsRoutes } from './proofs.ts';
import { receiptsRoutes } from './receipts.ts';

/** Every route of the grants; app.ts mounts it once. */
export const vnRoutes: FastifyPluginAsyncZod = async (app) => {
  for (const routes of [coreRoutes, projectsRoutes, conditionsRoutes, plansRoutes, receiptsRoutes, incomesRoutes, importsRoutes, proofsRoutes, inventoryRoutes, closingRoutes, budgetRoutes, deadlinesRoutes]) await app.register(routes);
};
