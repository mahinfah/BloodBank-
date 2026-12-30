import { withDatabase } from './cli.js';

void withDatabase(async (db) => {
  const done = await db.runMigrations({ transaction: 'all' });
  console.log(
    done.length
      ? `Created or updated the tables: ${done.map((m) => m.name).join(', ')}`
      : 'The tables are already up to date',
  );
});
