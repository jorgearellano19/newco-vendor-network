import { config } from './config.js';
import { openDb } from './db/index.js';
import { createApp } from './app.js';

const db = openDb(config.dbPath);
createApp({ db }).listen(config.port, () => console.log(`API on http://localhost:${config.port}`));
