// Apply database/schema.sql (idempotent) to DATABASE_URL: `npm run db:migrate`.
import { migrate, getPool } from '../server/db.js';

await migrate();
console.log('Migrasi skema d5rent selesai.');
await getPool().end();
