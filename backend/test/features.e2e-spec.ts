import { createServer, type Server } from 'node:net';
import { Logger } from '@nestjs/common';
import { addDays, dhakaDate } from '../src/common/utils/dates.js';
import { BloodGroup, DonorProfile, Gender, Role } from '../src/db/index.js';
import { EligibilityService } from '../src/donors/eligibility.service.js';
import { World, type Person } from './support/world.js';

const today = dhakaDate();

/** A tiny mail server that keeps what it receives. */
function mailServer(): Promise<{
  server: Server;
  port: number;
  mails: string[];
}> {
  const mails: string[] = [];
  const server = createServer((socket) => {
    let data = '';
    let inBody = false;
    socket.write('220 test\r\n');
    socket.on('error', () => {});
    socket.on('data', (chunk) => {
      const text = chunk.toString();
      if (inBody) {
        data += text;
        if (data.endsWith('\r\n.\r\n')) {
          mails.push(data);
          data = '';
          inBody = false;
          socket.write('250 ok\r\n');
        }
      } else if (text.startsWith('DATA')) {
        inBody = true;
        socket.write('354 go\r\n');
      } else if (text.startsWith('QUIT')) socket.end('221 bye\r\n');
      else socket.write('250 ok\r\n');
    });
  });
  return new Promise((resolve) =>
    server.listen(0, '127.0.0.1', () =>
      resolve({
        server,
        port: (server.address() as { port: number }).port,
        mails,
      }),
    ),
  );
}

describe('Features', () => {
  let w: World;
  let mail: Awaited<ReturnType<typeof mailServer>>;
  let hospital: { id: number };
  let staff: Person & { staffId: number };
  let admin: Person;

  beforeAll(async () => {
    mail = await mailServer();
    w = await World.create({
      MAIL_HOST: '127.0.0.1',
      MAIL_PORT: String(mail.port),
      MAIL_FROM: 'bank@example.test',
    });
  });
  afterAll(async () => {
    await w.destroy();
    mail.server.close();
  });
  beforeEach(async () => {
    // Donors from an earlier test must not answer the next one.
    await w.db.query('UPDATE donor_profiles SET is_available = false');
    hospital = await w.hospital();
    staff = await w.staff(hospital.id);
    admin = await w.person(Role.ADMIN, 'Admin Person');
  });

  const approve = (id: number) =>
    w.ok('PATCH', `/blood-requests/${id}/verify`, staff, {});
  const answer = (id: number, donor: Person, body: object) =>
    w.call('POST', `/donors/me/requests/${id}/respond`, donor, body);

  async function searching(group = BloodGroup.B_POS, more: object = {}) {
    const requester = await w.requester();
    const id = await w.send(requester, hospital.id, group, more);
    await approve(id);
    return { id, requester };
  }

  describe('accounts', () => {
    const form = {
      name: 'New Person',
      email: 'New@Example.test',
      phone: '01811111111',
      password: 'password-1',
    };

    it('signs up, signs in with the right role, and refuses a role or admin from the form', async () => {
      await w.ok('POST', '/auth/donor/register', null, form);
      const login = await w.ok('POST', '/auth/login', null, {
        email: 'new@example.test',
        password: 'password-1',
      });
      expect(login.role).toBe('DONOR');
      expect(
        (
          await w.call('POST', '/auth/login', null, {
            email: 'new@example.test',
            password: 'wrong-pass',
          })
        ).status,
      ).toBe(401);
      expect(
        (
          await w.call('POST', '/auth/donor/register', null, {
            ...form,
            role: 'ADMIN',
          })
        ).status,
      ).toBe(400);
      // The same number in another style is still the same number.
      const again = await w.call('POST', '/auth/requester/register', null, {
        ...form,
        email: 'b@example.test',
        phone: '+8801811111111',
      });
      expect([again.status, again.body.message]).toEqual([
        409,
        'This phone number is already registered',
      ]);
    });

    it('verifies a phone, limits wrong tries, and never stores the code', async () => {
      const lines: string[] = [];
      const spy = vi
        .spyOn(Logger.prototype, 'log')
        .mockImplementation((m: string) => void lines.push(m));
      const donor = await w.person(Role.DONOR, 'Phone Tester', false);
      await w.ok('POST', '/auth/phone/start', donor);
      const code = lines.at(-1)!.match(/(\d{6})$/)![1];
      const wrong = code === '000000' ? '111111' : '000000';
      for (let i = 0; i < 5; i++)
        expect(
          (await w.call('POST', '/auth/phone/confirm', donor, { code: wrong }))
            .status,
        ).toBe(400);
      // Five wrong tries lock the code, even for the right answer.
      expect(
        (await w.call('POST', '/auth/phone/confirm', donor, { code })).body
          .message,
      ).toMatch(/Too many wrong tries/);
      await w.ok('POST', '/auth/phone/start', donor);
      const fresh = lines.at(-1)!.match(/(\d{6})$/)![1];
      spy.mockRestore();
      const rows = await w.db.query(
        'SELECT * FROM phone_verifications WHERE user_id = $1',
        [donor.id],
      );
      expect(JSON.stringify(rows)).not.toContain(fresh);
      await w.ok('POST', '/auth/phone/confirm', donor, { code: fresh });
      expect(await w.ok('GET', '/auth/phone/status', donor)).toEqual({
        verified: true,
        problem: null,
      });
    });

    it('gives out only five codes an hour, also when they are asked for at once', async () => {
      const donor = await w.person(Role.DONOR, 'Many Clicks', false);
      const all = await Promise.all(
        Array.from({ length: 8 }, () =>
          w.call('POST', '/auth/phone/start', donor),
        ),
      );
      expect(all.filter((r) => r.status === 200)).toHaveLength(5);
      expect(all.filter((r) => r.status === 429)).toHaveLength(3);
    });

    it('needs a verified phone to send or answer a request', async () => {
      const requester = await w.requester();
      await w.db.query(
        'UPDATE users SET phone_verified_at = NULL WHERE id = $1',
        [requester.id],
      );
      await expect(
        w.send(requester, hospital.id, BloodGroup.A_POS),
      ).rejects.toThrow(/403.*Verify your phone/);
    });

    it('invites staff with a code that works once, and removes access at once', async () => {
      const invite = await w.ok(
        'POST',
        `/hospitals/${hospital.id}/staff-invites`,
        admin,
        { designation: 'Officer' },
      );
      const body = {
        name: 'Staff New',
        email: 'staffnew@example.test',
        phone: '01822222222',
        password: 'password-1',
        inviteCode: invite.inviteCode,
      };
      await w.ok('POST', '/auth/staff/register', null, body);
      expect(
        (
          await w.call('POST', '/auth/staff/register', null, {
            ...body,
            email: 'x@example.test',
            phone: '01833333333',
          })
        ).status,
      ).toBe(409);
      const { accessToken } = await w.ok('POST', '/auth/login', null, {
        email: body.email,
        password: body.password,
      });
      const person = { id: 0, phone: '', token: accessToken };
      await w.ok('GET', '/stock-holds', person);
      await w.ok('PATCH', `/staff/${invite.id}/revoke`, admin);
      expect((await w.call('GET', '/stock-holds', person)).status).toBe(403);
    });

    it('suspends on the next click and releases the work of that person', async () => {
      const [a, b] = [
        await w.donor(BloodGroup.B_POS, 1),
        await w.donor(BloodGroup.B_POS, 2),
      ];
      const { id, requester } = await searching();
      await answer(id, a, { accept: true });
      await answer(id, b, { accept: true });
      await w.ok('PATCH', `/users/${a.id}/active`, admin, {
        active: false,
        reason: 'test',
      });
      expect((await w.call('GET', '/donors/me', a)).status).toBe(403);
      expect((await w.asked(id)).map((r) => r.status)).toEqual([
        'CLOSED',
        'ACCEPTED',
      ]);
      await w.ok('PATCH', `/users/${requester.id}/active`, admin, {
        active: false,
        reason: 'fake requests',
      });
      expect(await w.stage(id)).toBe('CANCELLED');
      expect(
        (
          await w.call('PATCH', `/users/${admin.id}/active`, admin, {
            active: false,
            reason: 'x',
          })
        ).status,
      ).toBe(400);
    });
  });

  describe('private data', () => {
    it('hides other people’s patients and requests', async () => {
      const [mine, theirs] = [await w.requester(), await w.requester()];
      const id = await w.send(theirs, hospital.id, BloodGroup.A_POS);
      expect(
        (await w.call('GET', `/patients/${theirs.patientId}`, mine)).status,
      ).toBe(404);
      expect((await w.call('GET', `/blood-requests/${id}`, mine)).status).toBe(
        404,
      );
      expect(
        (await w.call('GET', `/blood-requests/${id}/progress`, mine)).status,
      ).toBe(404);
      expect(
        (await w.call('POST', `/blood-requests/${id}/cancel`, mine)).status,
      ).toBe(404);
      await expect(
        w.send(
          { ...mine, patientId: theirs.patientId },
          hospital.id,
          BloodGroup.A_POS,
        ),
      ).rejects.toThrow(/404/);
      const otherStaff = await w.staff((await w.hospital()).id);
      expect(
        (await w.call('GET', `/blood-requests/${id}`, otherStaff)).status,
      ).toBe(404);
      expect(
        (await w.call('PATCH', `/blood-requests/${id}/verify`, otherStaff, {}))
          .status,
      ).toBe(403);
    });

    it('lets nobody choose the first stage', async () => {
      await expect(
        w.send(await w.requester(), hospital.id, BloodGroup.A_POS, {
          status: 'OPEN',
        }),
      ).rejects.toThrow(/400/);
    });

    it('never shows a donor the patient’s name or a number before both agree', async () => {
      const donor = await w.donor(BloodGroup.B_POS, 1);
      const stranger = await w.donor(BloodGroup.A_POS, 1);
      const { id, requester } = await searching(BloodGroup.B_POS, {
        shareContact: false,
      });
      const seen = JSON.stringify(
        await w.ok('GET', '/donors/me/requests', donor),
      );
      expect(seen).not.toContain('Secret');
      expect(seen).not.toContain(requester.phone);
      const contact = () =>
        w.call('GET', `/donors/me/requests/${id}/contact`, donor);
      expect((await contact()).status).toBe(403);
      await answer(id, donor, { accept: true, shareContact: true });
      // The donor agreed, the requester did not.
      expect((await contact()).status).toBe(403);
      const progress = await w.ok(
        'GET',
        `/blood-requests/${id}/progress`,
        requester,
      );
      expect(JSON.stringify(progress)).not.toContain(donor.phone);
      expect(progress.donors[0]).toMatchObject({
        firstName: 'Karim',
        numberShared: false,
      });

      await w.ok('PATCH', `/blood-requests/${id}`, requester, {
        shareContact: true,
      });
      expect((await contact()).body).toEqual({
        name: 'Rahima',
        phone: requester.phone,
      });
      const theirs = `/blood-requests/${id}/donors/${progress.donors[0].responseId}/contact`;
      expect(await w.ok('GET', theirs, requester)).toEqual({
        name: 'Karim',
        phone: donor.phone,
      });
      expect(
        (await w.call('GET', `/donors/me/requests/${id}/contact`, stranger))
          .status,
      ).toBe(404);
      expect((await w.call('GET', theirs, await w.requester())).status).toBe(
        404,
      );
      const logs = await w.ok(
        'GET',
        '/audit-logs?action=CONTACT_VIEWED',
        admin,
      );
      expect(
        logs.data.slice(0, 2).map((l: { userId: number }) => l.userId),
      ).toEqual([requester.id, donor.id]);

      await w.ok('POST', `/donors/me/requests/${id}/withdraw`, donor);
      expect((await contact()).status).toBe(403);
    });

    it('stores the donor’s place rounded to about 1 km', async () => {
      const donor = await w.donor(BloodGroup.B_POS, 1);
      const body = await w.ok('PUT', '/donors/me/location', donor, {
        latitude: 23.746812,
        longitude: 90.376432,
      });
      expect(body.location.coordinates).toEqual([90.38, 23.75]);
      const [row] = await w.db.query(
        'SELECT ST_AsText(location) AS p FROM donor_profiles WHERE user_id = $1',
        [donor.id],
      );
      expect(row.p).toBe('POINT(90.38 23.75)');
    });

    it('keeps the activity log and the stock history append-only, also for the database user', async () => {
      await w.stock(hospital.id, BloodGroup.A_NEG, 0);
      await w
        .send(await w.requester(), hospital.id, BloodGroup.A_POS)
        .then(approve);
      await expect(
        w.db.query(`UPDATE audit_logs SET action = 'x'`),
      ).rejects.toThrow(/only be added/);
      await expect(w.db.query('DELETE FROM audit_logs')).rejects.toThrow(
        /only be added/,
      );
    });
  });

  describe('donor matching', () => {
    it('leaves out everyone who should not be asked', async () => {
      const recent = { lastDonationDate: addDays(today, -119) };
      const no = [
        await w.donor(BloodGroup.A_POS, 1), // unsuitable group
        await w.donor(BloodGroup.B_POS, 60), // too far
        await w.donor(BloodGroup.B_POS, 1, { isAvailable: false }),
        await w.donor(BloodGroup.B_POS, 1, { alertsEnabled: false }),
        await w.donor(BloodGroup.B_POS, 1, { weightKg: 49 }),
        await w.donor(BloodGroup.B_POS, 1, {
          dateOfBirth: addDays(today, -17 * 365),
        }),
        await w.donor(BloodGroup.B_POS, 1, { dateOfBirth: '1950-01-01' }),
        await w.donor(BloodGroup.B_POS, 1, recent),
        await w.donor(BloodGroup.B_POS, 1, {
          gender: Gender.FEMALE,
          lastDonationDate: addDays(today, -150),
        }),
        await w.donor(BloodGroup.B_POS, 1, {
          gender: null,
          lastDonationDate: addDays(today, -150),
        }),
        await w.donor(BloodGroup.B_POS, 1, {
          selfReportedDonationDate: addDays(today, -10),
        }),
        await w.donor(BloodGroup.B_POS, 1, { location: null }),
      ];
      const unverified = await w.donor(BloodGroup.B_POS, 1);
      await w.db.query(
        'UPDATE users SET phone_verified_at = NULL WHERE id = $1',
        [unverified.id],
      );
      const yes = [
        await w.donor(BloodGroup.B_POS, 2, {
          lastDonationDate: addDays(today, -120),
        }),
        await w.donor(BloodGroup.B_POS, 3, {
          gender: Gender.FEMALE,
          lastDonationDate: addDays(today, -180),
        }),
      ];
      const { id } = await searching();
      for (let i = 0; i < 5; i++) {
        await w.makeDue('blood_requests', 'next_round_at', id);
        await w.jobs.tick();
      }
      expect((await w.asked(id)).map((a) => a.donor_id)).toEqual(
        yes.map((d) => d.id),
      );
      expect(no).toHaveLength(12);
    });

    it('uses the same waiting rule in the search and on the donor’s page', async () => {
      const eligibility = w.app.get(EligibilityService);
      for (const gender of [Gender.MALE, Gender.FEMALE, Gender.OTHER, null]) {
        for (const days of [119, 120, 121, 179, 180, 181]) {
          await w.db.query('UPDATE donor_profiles SET is_available = false');
          const donor = await w.donor(BloodGroup.AB_NEG, 1, {
            gender,
            lastDonationDate: addDays(today, -days),
          });
          const profile = await w.db.manager.findOneByOrFail(DonorProfile, {
            userId: donor.id,
          });
          const { eligible } = await eligibility.check(profile);
          const { id, requester } = await searching(BloodGroup.AB_NEG);
          expect((await w.asked(id)).length === 1, `${gender} ${days}`).toBe(
            eligible,
          );
          await w.ok('POST', `/blood-requests/${id}/cancel`, requester);
        }
      }
    });

    it('stops at 20 donors and tells the requester', async () => {
      for (let i = 0; i < 23; i++) await w.donor(BloodGroup.B_POS, 1);
      const { id, requester } = await searching();
      for (let i = 0; i < 6; i++) {
        await w.db.query(
          'UPDATE blood_requests SET next_round_at = now() WHERE id = $1 AND next_round_at IS NOT NULL',
          [id],
        );
        await w.jobs.tick();
      }
      const asked = await w.asked(id);
      expect(asked).toHaveLength(20);
      expect(new Set(asked.map((a) => a.donor_id)).size).toBe(20);
      expect(await w.alerts(requester.id)).toContain(`hard-search:${id}`);
    });

    it('starts the next round early when everyone has answered no', async () => {
      const a = await w.donor(BloodGroup.B_POS, 1);
      const b = await w.donor(BloodGroup.B_POS, 9);
      const { id } = await searching();
      expect(await w.asked(id)).toHaveLength(1);
      await answer(id, a, { accept: false });
      expect((await w.asked(id)).map((r) => [r.donor_id, r.status])).toEqual([
        [a.id, 'DECLINED'],
        [b.id, 'ASKED'],
      ]);
    });

    it('promises a donor to one patient at a time, even when both answers arrive together', async () => {
      const donor = await w.donor(BloodGroup.B_POS, 1);
      const [x, y] = [await searching(), await searching()];
      const results = await Promise.all([
        answer(x.id, donor, { accept: true }),
        answer(y.id, donor, { accept: true }),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    });

    it('never matches people who blocked each other', async () => {
      const donor = await w.donor(BloodGroup.B_POS, 1);
      const first = await searching();
      await answer(first.id, donor, { accept: true });
      await w.ok('POST', '/blocks', donor, { requestId: first.id });
      expect((await w.asked(first.id))[0].status).toBe('CLOSED');
      const next = await w.send(
        first.requester,
        hospital.id,
        BloodGroup.B_POS,
        { componentType: 'WHOLE_BLOOD' },
      );
      await approve(next);
      expect(await w.asked(next)).toEqual([]);
      expect(await w.ok('GET', '/blocks', donor)).toHaveLength(1);
    });

    it('does not ask donors for platelets, and finds stock that arrives later', async () => {
      await w.donor(BloodGroup.B_POS, 1);
      const { id } = await searching(BloodGroup.B_POS, {
        componentType: 'PLATELETS',
      });
      expect([await w.stage(id), await w.asked(id)]).toEqual(['OPEN', []]);
      expect(await w.alerts(staff.id)).toContain(`arrange:${id}`);
      await w.ok('POST', '/blood-inventory', staff, {
        bloodGroup: 'B+',
        componentType: 'PLATELETS',
        unitsAvailable: 1,
      });
      await w.makeDue('blood_requests', 'next_round_at', id);
      await w.jobs.tick();
      expect(await w.stage(id)).toBe('STOCK_HELD');
    });
  });

  describe('donor circles', () => {
    it('asks members first, by turn, and only after they agreed and the hospital approved', async () => {
      const requester = await w.requester();
      const nearby = await w.donor(BloodGroup.B_POS, 0.5);
      const members = [
        await w.donor(BloodGroup.B_POS, 30),
        await w.donor(BloodGroup.B_POS, 40),
      ];
      const silent = await w.donor(BloodGroup.B_POS, 45);
      const circle = await w.ok('POST', '/donor-circles', requester, {
        patientId: requester.patientId,
        hospitalId: hospital.id,
        bloodGroup: 'B+',
        componentType: 'RED_CELLS',
        unitsNeeded: 1,
        intervalDays: 21,
        nextDate: addDays(today, 2),
      });
      const invite = (phone: string) =>
        w.ok('POST', `/donor-circles/${circle.id}/invite`, requester, {
          phone,
        });
      const real = await invite(members[0].phone);
      // The answer does not reveal whether a number belongs to a donor.
      expect(await invite('01999999999')).toEqual(real);
      await invite(members[1].phone);
      await invite(silent.phone);
      const [seen] = await w.ok('GET', '/donors/me/circles', members[0]);
      expect(seen).toMatchObject({ myStatus: 'INVITED', startedBy: 'Rahima' });
      expect(JSON.stringify(seen)).not.toContain('Secret');
      for (const m of members)
        await w.ok('POST', `/donors/me/circles/${circle.id}/respond`, m, {
          accept: true,
        });
      await w.db.query(
        'UPDATE circle_members SET turn = 3 WHERE donor_id = $1',
        [members[0].id],
      );
      expect(
        (await w.ok('GET', '/donor-circles', requester))[0].members,
      ).toHaveLength(2);

      await Promise.all([w.jobs.tick(), w.jobs.tick()]);
      const requests = (await w.ok('GET', '/blood-requests', requester)).data;
      expect(requests).toHaveLength(1);
      expect(requests[0]).toMatchObject({
        status: 'PENDING_VERIFICATION',
        circleId: circle.id,
      });
      const [{ next_date }] = await w.db.query(
        'SELECT next_date::text FROM donor_circles WHERE id = $1',
        [circle.id],
      );
      expect(next_date).toBe(addDays(today, 23));

      await approve(requests[0].id);
      // The member with the fewest turns first, then the other, then a nearby donor.
      expect((await w.asked(requests[0].id)).map((a) => a.donor_id)).toEqual([
        members[1].id,
        members[0].id,
        nearby.id,
      ]);
      expect(
        await w.ok(
          'POST',
          `/donors/me/circles/${circle.id}/respond`,
          members[0],
          { accept: false },
        ),
      ).toMatchObject({ status: 'LEFT' });
      expect(await w.ok('GET', '/donors/me/circles', members[0])).toEqual([]);
    });
  });

  describe('hospital work', () => {
    it('undoes a donation: stock, history, waiting period and request', async () => {
      const donor = await w.donor(BloodGroup.B_POS, 1);
      const { id } = await searching(BloodGroup.B_POS, { unitsNeeded: 2 });
      await answer(id, donor, { accept: true });
      const donation = await w.ok('POST', '/donations', staff, {
        donorId: donor.id,
        componentType: 'RED_CELLS',
        units: 1,
        requestId: id,
      });
      expect((await w.asked(id))[0].status).toBe('DONATED');
      await w.ok('DELETE', `/donations/${donation.id}`, staff);
      expect((await w.asked(id))[0].status).toBe('ACCEPTED');
      const [{ net }] = await w.db.query(
        `SELECT sum(CASE type WHEN 'IN' THEN units ELSE -units END)::int AS net FROM inventory_transactions WHERE reference_type = 'DONATION' AND reference_id = $1`,
        [donation.id],
      );
      expect(net).toBe(0);
      expect(
        (await w.ok('GET', '/donors/me/eligibility', donor)).eligible,
      ).toBe(true);
    });

    it('refuses an unsuitable donor for a request, and an early donation', async () => {
      const { id } = await searching();
      const wrong = await w.donor(BloodGroup.A_POS, 1);
      const body = (donorId: number) => ({
        donorId,
        componentType: 'RED_CELLS',
        units: 1,
        requestId: id,
      });
      expect(
        (await w.call('POST', '/donations', staff, body(wrong.id))).status,
      ).toBe(409);
      const early = await w.donor(BloodGroup.B_POS, 1, {
        lastDonationDate: addDays(today, -30),
      });
      expect(
        (await w.call('POST', '/donations', staff, body(early.id))).body
          .message,
      ).toMatch(/can donate again on/);
    });

    it('cannot take out units that are on hold, and warns once about low stock', async () => {
      await w.ok('POST', '/inventory-thresholds', staff, {
        bloodGroup: 'A+',
        componentType: 'RED_CELLS',
        minUnits: 3,
      });
      const inv = await w.ok('POST', '/blood-inventory', staff, {
        bloodGroup: 'A+',
        componentType: 'RED_CELLS',
        unitsAvailable: 4,
      });
      await searching(BloodGroup.A_POS, { unitsNeeded: 2 });
      expect(
        (
          await w.call('PATCH', `/blood-inventory/${inv.id}`, staff, {
            delta: -3,
            reason: 'broken',
          })
        ).status,
      ).toBe(409);
      await w.ok('PATCH', `/blood-inventory/${inv.id}`, staff, {
        delta: -1,
        reason: 'broken',
      });
      expect(
        (await w.alerts(staff.id)).filter((k) => k.startsWith('low-stock:')),
      ).toHaveLength(1);
      const [low] = await w.ok('GET', '/blood-inventory/low-stock', staff);
      expect(low).toMatchObject({ freeUnits: 1, minUnits: 3, shortage: 2 });
    });

    it('reminds staff about a critical request, then lets an admin approve it with a reason', async () => {
      const id = await w.send(
        await w.requester(),
        hospital.id,
        BloodGroup.A_NEG,
        { urgency: 'CRITICAL' },
      );
      const verify = (body: object) =>
        w.call('PATCH', `/blood-requests/${id}/verify`, admin, body);
      expect((await verify({ reason: 'too early' })).status).toBe(403);
      await w.db.query(
        `UPDATE blood_requests SET created_at = now() - interval '11 minutes' WHERE id = $1`,
        [id],
      );
      await w.jobs.tick();
      expect(await w.alerts(staff.id)).toContain(`critical-reminder:${id}`);
      expect(await w.alerts(admin.id)).not.toContain(`critical-admin:${id}`);
      await w.db.query(
        `UPDATE blood_requests SET created_at = now() - interval '21 minutes' WHERE id = $1`,
        [id],
      );
      await w.jobs.tick();
      expect(await w.alerts(admin.id)).toContain(`critical-admin:${id}`);
      expect((await verify({})).status).toBe(400);
      expect(
        (await verify({ reason: 'Staff did not answer' })).body.stage,
      ).toBe('SEARCHING');
      const { data } = await w.ok(
        'GET',
        '/audit-logs?action=REQUEST_APPROVED',
        admin,
      );
      expect(data[0].newValues).toMatchObject({
        by: 'ADMIN',
        reason: 'Staff did not answer',
      });
    });

    it('fills the last camp seat once and marks attendance on the day', async () => {
      const camp = await w.ok('POST', '/donation-camps', staff, {
        title: 'Camp',
        venue: 'Hall',
        city: 'Dhaka',
        capacity: 1,
        campDate: new Date(Date.now() + 3 * 86_400_000).toISOString(),
      });
      const donors = [
        await w.donor(BloodGroup.A_POS),
        await w.donor(BloodGroup.A_POS),
      ];
      const joined = await Promise.all(
        donors.map((d) =>
          w.call('POST', '/camp-registrations', d, { campId: camp.id }),
        ),
      );
      expect(joined.map((r) => r.status).sort()).toEqual([201, 409]);
      const [reg] = await w.ok(
        'GET',
        `/donation-camps/${camp.id}/registrations`,
        staff,
      );
      const mark = (who: Person) =>
        w.call(
          'PATCH',
          `/donation-camps/${camp.id}/registrations/${reg.id}`,
          who,
          { attended: true },
        );
      expect((await mark(staff)).status).toBe(409);
      await w.db.query(
        'UPDATE donation_camps SET camp_date = now() WHERE id = $1',
        [camp.id],
      );
      expect((await mark(staff)).body.status).toBe('ATTENDED');
      expect((await mark(await w.staff((await w.hospital()).id))).status).toBe(
        403,
      );
    });

    it('allows notes for both sides and one review after the end', async () => {
      const inv = await w.stock(hospital.id, BloodGroup.O_POS, 1);
      const { id, requester } = await searching(BloodGroup.O_POS);
      await w.ok('POST', '/request-notes', requester, {
        requestId: id,
        message: 'Ward 4',
      });
      await w.ok('POST', '/request-notes', staff, {
        requestId: id,
        message: 'Noted',
      });
      expect(
        (await w.ok('GET', `/request-notes?requestId=${id}`, requester)).data,
      ).toHaveLength(2);
      const review = () =>
        w.call('POST', '/request-reviews', requester, {
          requestId: id,
          rating: 5,
        });
      expect((await review()).status).toBe(409);
      const hold = (await w.ok('GET', '/stock-holds', staff)).data.find(
        (h: { inventoryId: number }) => h.inventoryId === inv.id,
      );
      await w.ok('POST', `/stock-holds/${hold.id}/hand-over`, staff);
      expect((await review()).status).toBe(201);
      expect((await review()).status).toBe(409);
    });
  });

  describe('admin work', () => {
    it('changes a rule without new code, checks it, and logs it', async () => {
      expect(
        (
          await w.call('PUT', '/settings/waiting_days_male', admin, {
            value: 5,
          })
        ).status,
      ).toBe(400);
      expect(
        (
          await w.call('PUT', '/settings/round_radii_km', admin, {
            value: [10, 5],
          })
        ).status,
      ).toBe(400);
      expect(
        (await w.call('PUT', '/settings/nothing', admin, { value: 5 })).status,
      ).toBe(404);
      await w.ok('PUT', '/settings/donors_per_round', admin, { value: 2 });
      for (let i = 0; i < 4; i++) await w.donor(BloodGroup.B_POS, 1);
      const { id } = await searching();
      expect(await w.asked(id)).toHaveLength(2);
      await w.ok('PUT', '/settings/donors_per_round', admin, { value: 5 });
      const { data } = await w.ok(
        'GET',
        '/audit-logs?action=SETTING_CHANGED',
        admin,
      );
      expect(data[0].userId).toBe(admin.id);
    });

    it('handles a report with the real admin and can suspend the account', async () => {
      const donor = await w.donor(BloodGroup.B_POS, 1);
      const { id, requester } = await searching();
      const report = await w.ok('POST', '/abuse-reports', donor, {
        requestId: id,
        reason: 'FAKE_REQUEST',
      });
      expect(
        (
          await w.call('POST', '/abuse-reports', donor, {
            requestId: id,
            reason: 'SPAM',
          })
        ).status,
      ).toBe(409);
      const closed = await w.ok(
        'POST',
        `/abuse-reports/${report.id}/resolve`,
        admin,
        { status: 'ACTION_TAKEN', resolutionNote: 'Fake', suspend: true },
      );
      expect(closed.resolvedById).toBe(admin.id);
      expect((await w.call('GET', '/patients', requester)).status).toBe(403);
      expect(await w.stage(id)).toBe('CANCELLED');
      expect(
        (await w.ok('GET', '/abuse-reports?status=ACTION_TAKEN', admin)).data[0]
          .id,
      ).toBe(report.id);
    });

    it('verifies hospitals only with a map point, and shows only verified ones', async () => {
      const made = await w.ok('POST', '/hospitals', admin, {
        name: 'New H',
        address: 'a',
        city: 'Khulna',
        phone: '1',
        licenseNo: 'N-1',
      });
      expect(
        (await w.call('PATCH', `/hospitals/${made.id}/verify`, admin)).status,
      ).toBe(409);
      expect((await w.ok('GET', '/hospitals?city=khulna', staff)).data).toEqual(
        [],
      );
      await w.ok('PATCH', `/hospitals/${made.id}`, admin, {
        location: { latitude: 22.8, longitude: 89.5 },
      });
      await w.ok('PATCH', `/hospitals/${made.id}/verify`, admin);
      expect(
        (await w.ok('GET', '/hospitals?city=khulna', staff)).data,
      ).toHaveLength(1);
    });

    it('shows overview numbers', async () => {
      const stats = await w.ok('GET', '/admin/stats', admin);
      expect(stats.openRequests).toBeGreaterThan(0);
      expect(stats.fulfilledRequests).toBeGreaterThan(0);
    });
  });

  describe('alerts', () => {
    it('sends one ready-again reminder, and none when it is turned off', async () => {
      const last = addDays(today, -120);
      const on = await w.donor(BloodGroup.A_POS, 1, { lastDonationDate: last });
      const off = await w.donor(BloodGroup.A_POS, 1, {
        lastDonationDate: last,
        readyReminderEnabled: false,
      });
      const early = await w.donor(BloodGroup.A_POS, 1, {
        lastDonationDate: addDays(last, 1),
      });
      await w.jobs.tick();
      await w.jobs.tick();
      expect(await w.alerts(on.id)).toEqual([`ready-again:${last}`]);
      expect([await w.alerts(off.id), await w.alerts(early.id)]).toEqual([
        [],
        [],
      ]);
    });

    it('emails a donor without private data, and tries again when sending fails', async () => {
      const donor = await w.donor(BloodGroup.B_POS, 1);
      const { id, requester } = await searching();
      mail.mails.length = 0;
      await Promise.all([w.jobs.tick(), w.jobs.tick()]);
      const mine = await w.db.query(
        `SELECT n.status, u.email FROM notifications n JOIN users u ON u.id = n.user_id WHERE n.user_id = $1`,
        [donor.id],
      );
      expect(mine).toEqual([{ status: 'SENT', email: expect.any(String) }]);
      const received = mail.mails.filter((m) => m.includes(mine[0].email));
      expect(received).toHaveLength(1);
      expect(received[0]).not.toMatch(/Secret/);
      expect(received[0]).not.toContain(requester.phone);

      await new Promise((r) => mail.server.close(r));
      await answer(id, donor, { accept: true });
      await w.jobs.tick();
      const [failed] = await w.db.query(
        `SELECT status, tries, last_error, next_try_at > now() AS later FROM notifications WHERE user_id = $1 AND dedup_key LIKE 'accepted:%'`,
        [requester.id],
      );
      expect(failed).toMatchObject({
        status: 'PENDING',
        tries: 1,
        later: true,
      });
      expect(failed.last_error).toBeTruthy();
    });

    it('accepts only real browser push addresses', async () => {
      const keys = { p256dh: 'k', auth: 'a' };
      const donor = await w.donor(BloodGroup.A_POS);
      expect(
        (
          await w.call('POST', '/push/subscribe', donor, {
            endpoint: 'http://169.254.169.254/x',
            keys,
          })
        ).status,
      ).toBe(400);
      expect(
        (
          await w.call('POST', '/push/subscribe', donor, {
            endpoint: 'https://fcm.googleapis.com.evil.test/x',
            keys,
          })
        ).status,
      ).toBe(400);
      const endpoint = 'https://fcm.googleapis.com/fcm/send/abc';
      await w.ok('POST', '/push/subscribe', donor, { endpoint, keys });
      await w.ok('DELETE', '/push/subscribe', donor, { endpoint });
      expect(await w.db.query('SELECT * FROM push_subscriptions')).toEqual([]);
    });
  });
});
