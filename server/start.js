// Local / single-server entry point: `npm start`.
import app from './index.js';
import { migrate } from './db.js';

const PORT = Number(process.env.PORT || 3000);

if (process.env.DB_AUTO_MIGRATE === 'true') {
  await migrate();
  console.log('Skema database d5rent siap.');
}

app.listen(PORT, () => {
  console.log(`DriveFive server running on http://localhost:${PORT}`);
});
