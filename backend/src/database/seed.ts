import * as bcrypt from 'bcrypt';
import type { EntityManager } from 'typeorm';
import {
  BloodGroup,
  BloodInventory,
  ComponentType,
  DonorProfile,
  Gender,
  Hospital,
  HospitalStaff,
  InventoryThreshold,
  LedgerType,
  Patient,
  Role,
  StaffStatus,
  User,
} from '../db/index.js';
import { recordLedger } from '../inventory/ledger.helper.js';
import { withDatabase } from './cli.js';

/** Made-up people and hospitals for trying the API on your own computer. */
void withDatabase(async (db) => {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Demo data is not allowed in production');
  }
  const password = process.env.DEMO_PASSWORD;
  if (!password || password.length < 8) {
    throw new Error('Set DEMO_PASSWORD (8 characters or more) in .env first');
  }
  const passwordHash = await bcrypt.hash(password, 10);

  await db.transaction(async (manager) => {
    if (await manager.existsBy(Hospital, { licenseNo: 'DEMO-001' })) {
      console.log('The demo data is already there');
      return;
    }
    let phone = 1700000000;
    const person = (
      m: EntityManager,
      name: string,
      email: string,
      role: Role,
    ) =>
      m.save(
        m.create(User, {
          name,
          email,
          phone: `+880${phone++}`,
          passwordHash,
          role,
          phoneVerifiedAt: new Date(),
        }),
      );
    const point = (latitude: number, longitude: number) => ({
      type: 'Point' as const,
      coordinates: [longitude, latitude],
    });

    const hospital = await manager.save(
      manager.create(Hospital, {
        name: 'Demo Central Hospital',
        address: '1 Demo Road',
        city: 'Dhaka',
        phone: '0200000000',
        licenseNo: 'DEMO-001',
        isVerified: true,
        location: point(23.75, 90.39),
      }),
    );
    const staff = await person(
      manager,
      'Demo Staff',
      'staff@demo.test',
      Role.HOSPITAL_STAFF,
    );
    await manager.save(
      manager.create(HospitalStaff, {
        hospitalId: hospital.id,
        userId: staff.id,
        inviteCode: 'DEMO-USED',
        status: StaffStatus.ACTIVE,
      }),
    );
    const requester = await person(
      manager,
      'Demo Requester',
      'requester@demo.test',
      Role.REQUESTER,
    );
    await manager.save(
      manager.create(Patient, {
        requesterId: requester.id,
        name: 'Demo Patient',
        age: 40,
      }),
    );

    const inv = await manager.save(
      manager.create(BloodInventory, {
        hospitalId: hospital.id,
        bloodGroup: BloodGroup.A_POS,
        componentType: ComponentType.RED_CELLS,
        unitsAvailable: 5,
      }),
    );
    await recordLedger(
      manager,
      inv.id,
      LedgerType.IN,
      5,
      'INITIAL_STOCK',
      'INVENTORY',
      inv.id,
    );
    await manager.save(
      manager.create(InventoryThreshold, {
        hospitalId: hospital.id,
        bloodGroup: BloodGroup.A_POS,
        componentType: ComponentType.RED_CELLS,
        minUnits: 3,
      }),
    );

    const groups = [
      BloodGroup.B_POS,
      BloodGroup.B_POS,
      BloodGroup.B_NEG,
      BloodGroup.O_POS,
      BloodGroup.O_NEG,
      BloodGroup.A_POS,
      BloodGroup.AB_POS,
      BloodGroup.B_POS,
    ];
    for (const [i, bloodGroup] of groups.entries()) {
      const donor = await person(
        manager,
        `Donor${i + 1} Demo`,
        `donor${i + 1}@demo.test`,
        Role.DONOR,
      );
      await manager.save(
        manager.create(DonorProfile, {
          userId: donor.id,
          bloodGroup,
          dateOfBirth: '1998-05-10',
          weightKg: 65,
          gender: i % 2 ? Gender.FEMALE : Gender.MALE,
          city: 'Dhaka',
          location: point(23.75 + i * 0.01, 90.39),
        }),
      );
    }
    console.log(
      'Demo data added. Sign in as staff@, requester@ or donor1@demo.test',
    );
  });
});
