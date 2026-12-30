import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { Client } from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { APP_OPTIONS, prepareApp } from '../../src/app-setup.js';
import { PasswordService } from '../../src/auth/password.service.js';
import { TokenService } from '../../src/auth/token.service.js';
import {
  BloodGroup,
  BloodInventory,
  ComponentType,
  DonorProfile,
  Gender,
  Hospital,
  HospitalStaff,
  Patient,
  Role,
  StaffStatus,
  User,
} from '../../src/db/index.js';
import { JobsService } from '../../src/jobs/jobs.service.js';

export interface Person {
  id: number;
  token: string;
  phone: string;
}

const env = (key: string, fallback: string) => process.env[key] ?? fallback;

function adminClient() {
  return new Client({
    host: env('TEST_DB_HOST', 'localhost'),
    port: Number(env('TEST_DB_PORT', '5432')),
    user: env('TEST_DB_USER', 'postgres'),
    password: process.env.TEST_DB_PASSWORD,
    database: env('TEST_DB_NAME', 'postgres'),
  });
}

/** Every test file gets its own new database, so files can run side by side. */
export class World {
  readonly dbName = `bb_test_${randomBytes(6).toString('hex')}`;
  app: INestApplication<App>;
  db: DataSource;
  jobs: JobsService;
  private serial = 10_000_000;

  static async create(extraEnv: Record<string, string> = {}): Promise<World> {
    const world = new World();
    const admin = adminClient();
    await admin.connect();
    await admin.query(`CREATE DATABASE ${world.dbName}`);
    await admin.end();
    Object.assign(process.env, {
      NODE_ENV: 'test',
      DB_HOST: env('TEST_DB_HOST', 'localhost'),
      DB_PORT: env('TEST_DB_PORT', '5432'),
      DB_USER: env('TEST_DB_USER', 'postgres'),
      DB_PASSWORD: process.env.TEST_DB_PASSWORD,
      DB_NAME: world.dbName,
      JWT_SECRET: randomBytes(32).toString('hex'),
      BCRYPT_SALT_ROUNDS: '4',
      PHONE_CHECK: 'console',
      JOBS_ENABLED: 'false',
      ...extraEnv,
    });
    const { databaseOptions } = await import('../../src/database/options.js');
    const migrator = new DataSource(databaseOptions());
    await migrator.initialize();
    await migrator.runMigrations();
    await migrator.destroy();
    await world.start();
    return world;
  }

  async start() {
    const { AppModule } = await import('../../src/app.module.js');
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    const app = module.createNestApplication<NestExpressApplication>({
      ...APP_OPTIONS,
      logger: false,
    });
    prepareApp(app);
    this.app = app;
    await this.app.init();
    this.db = this.app.get(DataSource);
    this.jobs = this.app.get(JobsService);
  }

  async restart(whileOff: () => Promise<void> = async () => {}) {
    // The change is made while no copy of the app is running.
    await this.app.close();
    const admin = new DataSource({
      ...(await import('../../src/database/options.js')).databaseOptions(),
    });
    await admin.initialize();
    const old = this.db;
    this.db = admin;
    await whileOff();
    await admin.destroy();
    this.db = old;
    await this.start();
  }

  async destroy() {
    await this.app.close();
    const admin = adminClient();
    await admin.connect();
    await admin.query(`DROP DATABASE ${this.dbName} WITH (FORCE)`);
    await admin.end();
  }

  /** call('POST', '/patients', person, body) */
  call(method: string, path: string, who?: Person | null, body?: object) {
    const verb = method.toLowerCase() as
      'get' | 'post' | 'patch' | 'put' | 'delete';
    const req = request(this.app.getHttpServer())[verb](path);
    if (who) void req.set('Authorization', `Bearer ${who.token}`);
    return body ? req.send(body) : req;
  }

  /** The same call, but fails the test unless it succeeded. Returns the body. */
  async ok(method: string, path: string, who?: Person | null, body?: object) {
    const res = await this.call(method, path, who, body);
    if (res.status >= 300) {
      throw new Error(
        `${method} ${path} -> ${res.status} ${JSON.stringify(res.body)}`,
      );
    }
    return res.body;
  }

  async person(
    role: Role,
    name = `${role} Person`,
    verified = true,
  ): Promise<Person> {
    const n = this.serial++;
    const user = await this.db.manager.save(
      this.db.manager.create(User, {
        name,
        email: `p${n}@example.test`,
        phone: `+88017${n}`,
        passwordHash: await this.app.get(PasswordService).hash('password-1'),
        role,
        phoneVerifiedAt: verified ? new Date() : null,
      }),
    );
    const { accessToken } = await this.app.get(TokenService).sign(user);
    return { id: user.id, token: accessToken, phone: user.phone };
  }

  hospital(latitude = 23.75, longitude = 90.39, name = 'Hospital') {
    const n = this.serial++;
    return this.db.manager.save(
      this.db.manager.create(Hospital, {
        name: `${name} ${n}`,
        address: 'Road 1',
        city: 'Dhaka',
        phone: '0200000000',
        licenseNo: `L-${n}`,
        isVerified: true,
        location: { type: 'Point', coordinates: [longitude, latitude] },
      }),
    );
  }

  async staff(hospitalId: number) {
    const person = await this.person(Role.HOSPITAL_STAFF);
    const row = await this.db.manager.save(
      this.db.manager.create(HospitalStaff, {
        hospitalId,
        userId: person.id,
        inviteCode: `used-${person.id}`,
        status: StaffStatus.ACTIVE,
      }),
    );
    return { ...person, staffId: row.id };
  }

  /** kmNorth is the distance from the default hospital. */
  async donor(
    bloodGroup: BloodGroup,
    kmNorth = 1,
    profile: Partial<DonorProfile> = {},
    name = 'Karim Uddin',
  ) {
    const person = await this.person(Role.DONOR, name);
    await this.db.manager.save(
      this.db.manager.create(DonorProfile, {
        userId: person.id,
        bloodGroup,
        dateOfBirth: '1995-01-01',
        weightKg: 65,
        gender: Gender.MALE,
        city: 'Dhaka',
        location: {
          type: 'Point',
          coordinates: [90.39, 23.75 + kmNorth / 110.75],
        },
        ...profile,
      }),
    );
    return person;
  }

  stock(
    hospitalId: number,
    bloodGroup: BloodGroup,
    units: number,
    componentType = ComponentType.RED_CELLS,
  ) {
    return this.db.manager.save(
      this.db.manager.create(BloodInventory, {
        hospitalId,
        bloodGroup,
        componentType,
        unitsAvailable: units,
      }),
    );
  }

  units(id: number) {
    return this.db.manager.findOneByOrFail(BloodInventory, { id });
  }

  async requester(name = 'Rahima Begum') {
    const person = await this.person(Role.REQUESTER, name);
    const patient = await this.db.manager.save(
      this.db.manager.create(Patient, {
        requesterId: person.id,
        name: 'Secret Patient',
      }),
    );
    return { ...person, patientId: patient.id };
  }

  async send(
    who: Person & { patientId: number },
    hospitalId: number,
    bloodGroup: BloodGroup,
    more: object = {},
  ): Promise<number> {
    const body = await this.ok('POST', '/blood-requests', who, {
      patientId: who.patientId,
      hospitalId,
      bloodGroup,
      componentType: ComponentType.RED_CELLS,
      unitsNeeded: 1,
      neededBy: new Date(Date.now() + 86_400_000).toISOString(),
      ...more,
    });
    return body.id;
  }

  /** Who has been asked, in the order they were asked. */
  async asked(
    requestId: number,
  ): Promise<{ donor_id: number; status: string; round: number }[]> {
    return this.db.query(
      'SELECT donor_id, status, round FROM request_responses WHERE request_id = $1 ORDER BY id',
      [requestId],
    );
  }

  async stage(requestId: number): Promise<string> {
    const [row] = await this.db.query(
      'SELECT status FROM blood_requests WHERE id = $1',
      [requestId],
    );
    return row.status;
  }

  /** Makes a saved time look as if it has passed. */
  makeDue(table: 'blood_requests' | 'stock_holds', column: string, id: number) {
    return this.db.query(
      `UPDATE ${table} SET ${column} = now() - interval '1 second' WHERE id = $1`,
      [id],
    );
  }

  async alerts(userId: number): Promise<string[]> {
    const rows = await this.db.query(
      'SELECT dedup_key FROM notifications WHERE user_id = $1 ORDER BY id',
      [userId],
    );
    return rows.map((r: { dedup_key: string }) => r.dedup_key);
  }
}
