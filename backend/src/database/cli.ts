import { DataSource } from 'typeorm';
import { databaseOptions } from './options.js';

/** Runs a setup command with a database connection and closes it afterwards. */
export async function withDatabase(work: (db: DataSource) => Promise<void>) {
  try {
    process.loadEnvFile();
  } catch {
    // No .env file: use the environment as it is.
  }
  const db = new DataSource(databaseOptions());
  try {
    await db.initialize();
    await work(db);
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  } finally {
    if (db.isInitialized) await db.destroy();
  }
}
