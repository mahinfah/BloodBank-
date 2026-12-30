import * as bcrypt from 'bcrypt';
import { normalisePhone } from '../common/utils/phone.js';
import { Role, User } from '../db/index.js';
import { withDatabase } from './cli.js';

/** Creates the first admin once. There is no web route that can create an admin. */
void withDatabase(async (db) => {
  const { ADMIN_NAME, ADMIN_EMAIL, ADMIN_PHONE, ADMIN_PASSWORD } = process.env;
  if (!ADMIN_EMAIL || !ADMIN_PHONE || !ADMIN_PASSWORD) {
    throw new Error('Set ADMIN_EMAIL, ADMIN_PHONE and ADMIN_PASSWORD first');
  }
  if (ADMIN_PASSWORD.length < 12) {
    throw new Error('ADMIN_PASSWORD must have at least 12 characters');
  }
  await db.transaction(async (manager) => {
    await manager.query(
      `SELECT pg_advisory_xact_lock(hashtext('first-admin'))`,
    );
    if (await manager.existsBy(User, { role: Role.ADMIN })) {
      console.log('An admin already exists. Nothing was changed');
      return;
    }
    await manager.save(
      manager.create(User, {
        name: ADMIN_NAME || 'Admin',
        email: ADMIN_EMAIL.trim().toLowerCase(),
        phone: normalisePhone(ADMIN_PHONE) as string,
        passwordHash: await bcrypt.hash(ADMIN_PASSWORD, 12),
        role: Role.ADMIN,
      }),
    );
    console.log('The first admin was created. Remove ADMIN_PASSWORD from .env');
  });
});
