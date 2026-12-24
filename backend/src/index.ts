import { app } from './app.js';
import { env } from './config/env.js';
import { initExperimentQueue } from './lib/experimentRunner.js';

async function bootstrap() {
  await initExperimentQueue();
  app.listen(env.port, () => {
    console.log(`[Backend] Synthetic User Intelligence API listening on http://localhost:${env.port}`);
  });
}

bootstrap().catch((err) => {
  console.error('[Backend] Fatal startup error:', err);
  process.exit(1);
});
