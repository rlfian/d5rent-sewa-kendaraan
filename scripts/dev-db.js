// Local throwaway PostgreSQL (PGlite) speaking the real wire protocol, for
// development and QA without a cloud database: `npm run dev:db`.
import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const port = Number(process.env.DEV_DB_PORT || 5433);
const db = await PGlite.create({ extensions: { btree_gist } });
const server = new PGLiteSocketServer({ db, port, host: '127.0.0.1' });
await server.start();
console.log(`Dev PostgreSQL (PGlite) listening on postgres://postgres@127.0.0.1:${port}/postgres`);
