import { createApp } from './app';
import { config } from './config';

const app = createApp();
const server = app.listen(config.port, '0.0.0.0', () => {
  console.log(`expense-budget listening on http://0.0.0.0:${config.port} (${config.nodeEnv})`);
});

const shutdown = () => {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 5000).unref();
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
