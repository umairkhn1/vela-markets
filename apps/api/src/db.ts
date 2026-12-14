import { PrismaClient } from '@prisma/client';
import { isTest } from './env.js';

export const prisma = new PrismaClient({
  log: isTest ? [] : ['warn', 'error'],
});

export type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];
