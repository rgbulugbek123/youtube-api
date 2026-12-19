import { resolve } from 'node:path';
import { openDatabase } from './database.js';
import { createApp } from './app.js';

const onRender = process.env.RENDER === 'true';
const defaultDatabase = onRender ? '/var/data/video-api.sqlite' : resolve('data', 'video-api.sqlite');
const db = openDatabase(process.env.DATABASE_PATH || defaultDatabase);
const app = createApp(db);
const host = process.env.HOST || (onRender ? '0.0.0.0' : '127.0.0.1');
const port = Number(process.env.PORT || 3000);
const server = app.listen(port, host, () => {
  console.log(`Video API docs: http://${host}:${server.address().port}/api-docs/`);
});
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close(() => db.close()));
}
