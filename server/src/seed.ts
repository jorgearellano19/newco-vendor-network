// `npm run seed`: delete the DB file and recreate it with users, sessions and vendors (no packets).
import { config } from './config.js';
import { resetDb, tableCounts } from './resetDb.js';

const db = resetDb(config.dbPath);
console.log(`Seeded ${config.dbPath}: ${tableCounts(db)}`);
db.close();
