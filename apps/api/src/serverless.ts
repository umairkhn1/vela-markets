/**
 * Serverless entry point (Vercel / AWS Lambda).
 *
 * The same Express app is exported as a single function. Background intervals are
 * disabled when SERVERLESS=true; settlement runs lazily on read and through
 * /api/cron/tick, which a scheduler can call.
 */
import { createApp } from './app.js';

const app = createApp();

export default app;
