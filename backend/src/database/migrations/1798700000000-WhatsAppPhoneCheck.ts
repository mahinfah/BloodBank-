import type { MigrationInterface, QueryRunner } from 'typeorm';

export class WhatsAppPhoneCheck1798700000000 implements MigrationInterface {
  name = 'WhatsAppPhoneCheck1798700000000';

  async up(db: QueryRunner) {
    await db.query(
      `ALTER TABLE "phone_verifications" ADD "problem" character varying(20)`,
    );
    await db.query(
      `CREATE INDEX "idx_phone_verifications_code" ON "phone_verifications" ("code_hash")`,
    );
  }

  async down(db: QueryRunner) {
    await db.query(`DROP INDEX "idx_phone_verifications_code"`);
    await db.query(`ALTER TABLE "phone_verifications" DROP COLUMN "problem"`);
  }
}
