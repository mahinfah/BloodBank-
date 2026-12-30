import type { DataSourceOptions } from 'typeorm';
import { ALL_ENTITIES } from '../db/index.js';
import { InitialSchema1798600000000 } from './migrations/1798600000000-InitialSchema.js';
import { WhatsAppPhoneCheck1798700000000 } from './migrations/1798700000000-WhatsAppPhoneCheck.js';

/** Used by the app, the migration command and the tests, so they can never differ. */
export function databaseOptions(
  env: Record<string, string | undefined> = process.env,
): DataSourceOptions {
  const need = (key: string) => {
    const value = env[key];
    if (!value) throw new Error(`${key} is missing. Set it in .env`);
    return value;
  };
  return {
    type: 'postgres',
    host: need('DB_HOST'),
    port: Number(env.DB_PORT ?? 5432),
    username: need('DB_USER'),
    password: need('DB_PASSWORD'),
    database: need('DB_NAME'),
    entities: ALL_ENTITIES,
    migrations: [InitialSchema1798600000000, WhatsAppPhoneCheck1798700000000],
    // Table changes happen only through migrations.
    synchronize: false,
  };
}
