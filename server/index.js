import { createApp } from './app.js';
import { openDatabase, resolveDatabasePath } from './db.js';
import { ensureDemoTrip } from './demo.js';
import { ensureDemoSociety } from './societyDemo.js';
import { ensureWednesdayFiddle } from './wednesdayFiddle.js';

const dbPath = resolveDatabasePath();
const db = openDatabase(dbPath);
ensureDemoTrip(db);
ensureDemoSociety(db);
ensureWednesdayFiddle(db);

const app = createApp(db);
const port = Number(process.env.PORT) || 3000;

app.listen(port, '0.0.0.0', () => {
  console.log(`FOREmat listening on http://0.0.0.0:${port}`);
  console.log(`Database: ${dbPath}`);
});
