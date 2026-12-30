import { BloodGroup } from '../src/db/index.js';
import { World } from './support/world.js';

/** The journeys from chapter 7 of the final design. Journey 4 is in roles.e2e-spec.ts. */
describe('Journeys', () => {
  let w: World;
  beforeEach(async () => {
    w = await World.create();
  });
  afterEach(() => w.destroy());

  it('1. stock covers a request: approve, hold, hand over, fulfilled', async () => {
    const hospital = await w.hospital();
    const staff = await w.staff(hospital.id);
    const donor = await w.donor(BloodGroup.A_POS);
    const stock = await w.stock(hospital.id, BloodGroup.A_POS, 5);
    const requester = await w.requester();

    const id = await w.send(requester, hospital.id, BloodGroup.A_POS, {
      unitsNeeded: 2,
    });
    expect(await w.stage(id)).toBe('PENDING_VERIFICATION');
    const approved = await w.ok(
      'PATCH',
      `/blood-requests/${id}/verify`,
      staff,
      {},
    );
    expect(approved.stage).toBe('STOCK_HELD');
    expect(await w.units(stock.id)).toMatchObject({
      unitsAvailable: 5,
      unitsOnHold: 2,
    });
    // Stock covered it, so no donor was disturbed.
    expect(await w.asked(id)).toEqual([]);
    expect(await w.alerts(donor.id)).toEqual([]);

    const holds = await w.ok('GET', '/stock-holds', staff);
    const done = await w.ok(
      'POST',
      `/stock-holds/${holds.data[0].id}/hand-over`,
      staff,
    );
    expect(done.requestStage).toBe('FULFILLED');
    expect(await w.units(stock.id)).toMatchObject({
      unitsAvailable: 3,
      unitsOnHold: 0,
    });

    const progress = await w.ok(
      'GET',
      `/blood-requests/${id}/progress`,
      requester,
    );
    expect(progress).toMatchObject({
      stage: 'FULFILLED',
      unitsCovered: 2,
      unitsReserved: 0,
    });
    const [{ units }] = await w.db.query(
      `SELECT units FROM inventory_transactions WHERE reason = 'HAND_OVER'`,
    );
    expect(units).toBe(2);
  });

  it('2. no stock: donors are asked in rounds, one withdraws, the standby takes the place', async () => {
    const hospital = await w.hospital();
    const staff = await w.staff(hospital.id);
    const requester = await w.requester();
    // Nearer O- donors must wait behind exact B+ donors.
    const oNeg = await w.donor(BloodGroup.O_NEG, 0.5);
    const near = [];
    for (let i = 0; i < 5; i++)
      near.push(await w.donor(BloodGroup.B_POS, 1 + i * 0.5, {}, `Near${i} X`));
    const tooFar = await w.donor(BloodGroup.B_POS, 8);

    const id = await w.send(requester, hospital.id, BloodGroup.B_POS, {
      urgency: 'CRITICAL',
    });
    await w.ok('PATCH', `/blood-requests/${id}/verify`, staff, {});
    expect(await w.stage(id)).toBe('SEARCHING');
    expect((await w.asked(id)).map((a) => a.donor_id)).toEqual(
      near.map((d) => d.id),
    );

    // Not due yet, so another tick asks nobody.
    await w.jobs.tick();
    expect(await w.asked(id)).toHaveLength(5);
    await w.makeDue('blood_requests', 'next_round_at', id);
    await w.jobs.tick();
    const second = (await w.asked(id)).slice(5);
    expect(second.map((a) => a.donor_id)).toEqual([tooFar.id, oNeg.id]);
    expect(second[0].round).toBe(2);

    expect(
      await w.ok('POST', `/donors/me/requests/${id}/respond`, near[0], {
        accept: true,
      }),
    ).toEqual({ status: 'ACCEPTED' });
    expect(await w.stage(id)).toBe('MATCHED');
    expect(
      await w.ok('POST', `/donors/me/requests/${id}/respond`, near[1], {
        accept: true,
      }),
    ).toEqual({ status: 'STANDBY' });
    // One donor and one standby are enough: everyone else is released.
    expect(
      (
        await w.call('POST', `/donors/me/requests/${id}/respond`, near[2], {
          accept: true,
        })
      ).status,
    ).toBe(409);

    await w.ok('POST', `/donors/me/requests/${id}/withdraw`, near[0]);
    const after = await w.asked(id);
    expect(after.slice(0, 2).map((a) => a.status)).toEqual([
      'WITHDRAWN',
      'ACCEPTED',
    ]);
    expect(await w.stage(id)).toBe('MATCHED');
    expect(
      (await w.alerts(near[1].id)).some((k) => k.startsWith('promoted:')),
    ).toBe(true);

    await w.ok('POST', '/donations', staff, {
      donorId: near[1].id,
      componentType: 'RED_CELLS',
      units: 1,
      requestId: id,
    });
    expect(await w.stage(id)).toBe('FULFILLED');
    const eligibility = await w.ok('GET', '/donors/me/eligibility', near[1]);
    expect(eligibility.eligible).toBe(false);
    expect(
      (await w.ok('GET', '/donors/me/donations', near[1])).data,
    ).toHaveLength(1);
  });

  it('2b. with no standby, a withdrawal starts the search again', async () => {
    const hospital = await w.hospital();
    const staff = await w.staff(hospital.id);
    const requester = await w.requester();
    const first = await w.donor(BloodGroup.B_POS, 1);
    const far = await w.donor(BloodGroup.B_POS, 9);
    const id = await w.send(requester, hospital.id, BloodGroup.B_POS);
    await w.ok('PATCH', `/blood-requests/${id}/verify`, staff, {});
    await w.ok('POST', `/donors/me/requests/${id}/respond`, first, {
      accept: true,
    });
    expect(await w.stage(id)).toBe('MATCHED');
    await w.ok('POST', `/donors/me/requests/${id}/withdraw`, first);
    expect(await w.stage(id)).toBe('SEARCHING');
    expect((await w.asked(id)).at(-1)).toMatchObject({
      donor_id: far.id,
      status: 'ASKED',
    });
  });

  it('3. two requests want the last unit at the same moment, and only one gets it', async () => {
    const hospital = await w.hospital();
    const staff = await w.staff(hospital.id);
    const stock = await w.stock(hospital.id, BloodGroup.O_NEG, 1);
    const ids: number[] = [];
    for (let i = 0; i < 6; i++)
      ids.push(
        await w.send(await w.requester(), hospital.id, BloodGroup.O_NEG),
      );

    // Hold the stock row for a moment, so that all six really reach it together.
    const blocker = w.db.createQueryRunner();
    await blocker.startTransaction();
    await blocker.query(
      'SELECT 1 FROM blood_inventory WHERE id = $1 FOR UPDATE',
      [stock.id],
    );
    const approvals = Promise.all(
      ids.map((id) => w.ok('PATCH', `/blood-requests/${id}/verify`, staff, {})),
    );
    await new Promise((r) => setTimeout(r, 500));
    await blocker.commitTransaction();
    await blocker.release();
    await approvals;
    const stages = await Promise.all(ids.map((id) => w.stage(id)));
    expect(stages.filter((s) => s === 'STOCK_HELD')).toHaveLength(1);
    expect(stages.filter((s) => s === 'SEARCHING')).toHaveLength(5);
    expect(await w.units(stock.id)).toMatchObject({
      unitsAvailable: 1,
      unitsOnHold: 1,
    });
    expect(await w.db.query('SELECT units FROM stock_holds')).toEqual([
      { units: 1 },
    ]);
  });

  it('3b. many donors accept at once, and only one place plus one standby is given', async () => {
    const hospital = await w.hospital();
    const staff = await w.staff(hospital.id);
    const donors = [];
    for (let i = 0; i < 5; i++) donors.push(await w.donor(BloodGroup.B_POS, 1));
    const id = await w.send(await w.requester(), hospital.id, BloodGroup.B_POS);
    await w.ok('PATCH', `/blood-requests/${id}/verify`, staff, {});
    const answers = await Promise.all(
      donors.map((d) =>
        w.call('POST', `/donors/me/requests/${id}/respond`, d, {
          accept: true,
        }),
      ),
    );
    expect(answers.map((a) => a.status).sort()).toEqual([
      200, 200, 409, 409, 409,
    ]);
    expect((await w.asked(id)).map((a) => a.status).sort()).toEqual([
      'ACCEPTED',
      'CLOSED',
      'CLOSED',
      'CLOSED',
      'STANDBY',
    ]);
  });

  it('5. a hold ends and a deadline passes while the app is off; both are handled after the restart', async () => {
    const hospital = await w.hospital();
    const staff = await w.staff(hospital.id);
    const stockA = await w.stock(hospital.id, BloodGroup.A_POS, 1);
    const stockB = await w.stock(hospital.id, BloodGroup.B_NEG, 1);
    const donor = await w.donor(BloodGroup.A_POS, 2);
    const held = await w.send(
      await w.requester(),
      hospital.id,
      BloodGroup.A_POS,
    );
    const late = await w.send(
      await w.requester(),
      hospital.id,
      BloodGroup.B_NEG,
    );
    await w.ok('PATCH', `/blood-requests/${held}/verify`, staff, {});
    await w.ok('PATCH', `/blood-requests/${late}/verify`, staff, {});
    expect([await w.stage(held), await w.stage(late)]).toEqual([
      'STOCK_HELD',
      'STOCK_HELD',
    ]);

    await w.restart(async () => {
      await w.db.query(
        `UPDATE stock_holds SET expires_at = now() - interval '1 minute' WHERE request_id = $1`,
        [held],
      );
      await w.makeDue('blood_requests', 'needed_by', late);
    });
    // Two copies of the app tick at the same time and still do each job once.
    await Promise.all([w.jobs.tick(), w.jobs.tick()]);

    expect(await w.stage(late)).toBe('EXPIRED');
    expect(await w.units(stockB.id)).toMatchObject({
      unitsAvailable: 1,
      unitsOnHold: 0,
    });
    // The hold ended, its unit is free again, and the search moved on to donors.
    expect(await w.units(stockA.id)).toMatchObject({
      unitsAvailable: 1,
      unitsOnHold: 0,
    });
    expect(await w.stage(held)).toBe('SEARCHING');
    expect(await w.asked(held)).toEqual([
      { donor_id: donor.id, status: 'ASKED', round: 1 },
    ]);
  });

  it('holds what stock has, asks donors for the rest, and finishes when both arrive', async () => {
    const hospital = await w.hospital();
    const other = await w.hospital(23.8, 90.39);
    const staff = await w.staff(hospital.id);
    const otherStaff = await w.staff(other.id);
    await w.stock(hospital.id, BloodGroup.O_NEG, 1); // own hospital, compatible group
    await w.stock(other.id, BloodGroup.B_POS, 1); // nearby hospital, exact group
    const donor = await w.donor(BloodGroup.B_POS, 1);
    const id = await w.send(
      await w.requester(),
      hospital.id,
      BloodGroup.B_POS,
      { unitsNeeded: 3 },
    );
    await w.ok('PATCH', `/blood-requests/${id}/verify`, staff, {});
    expect(await w.stage(id)).toBe('SEARCHING');

    const mine = (await w.ok('GET', '/stock-holds', staff)).data;
    const theirs = (await w.ok('GET', '/stock-holds', otherStaff)).data;
    expect([mine.length, theirs.length]).toEqual([1, 1]);
    // Staff cannot move another hospital's units.
    expect(
      (await w.call('POST', `/stock-holds/${theirs[0].id}/hand-over`, staff))
        .status,
    ).toBe(403);

    await w.ok('POST', `/donors/me/requests/${id}/respond`, donor, {
      accept: true,
    });
    expect(await w.stage(id)).toBe('MATCHED');
    await w.ok('POST', `/stock-holds/${mine[0].id}/hand-over`, staff);
    await w.ok('POST', `/stock-holds/${theirs[0].id}/hand-over`, otherStaff);
    expect(await w.stage(id)).toBe('MATCHED');
    await w.ok('POST', '/donations', staff, {
      donorId: donor.id,
      componentType: 'RED_CELLS',
      units: 1,
      requestId: id,
    });
    expect(await w.stage(id)).toBe('FULFILLED');
  });

  it('cancelling frees the stock and tells the donors', async () => {
    const hospital = await w.hospital();
    const staff = await w.staff(hospital.id);
    const stock = await w.stock(hospital.id, BloodGroup.A_POS, 1);
    const donor = await w.donor(BloodGroup.A_POS, 1);
    const requester = await w.requester();
    const id = await w.send(requester, hospital.id, BloodGroup.A_POS, {
      unitsNeeded: 2,
    });
    await w.ok('PATCH', `/blood-requests/${id}/verify`, staff, {});
    await w.ok('POST', `/donors/me/requests/${id}/respond`, donor, {
      accept: true,
    });
    await w.ok('POST', `/blood-requests/${id}/cancel`, requester);
    expect(await w.units(stock.id)).toMatchObject({
      unitsAvailable: 1,
      unitsOnHold: 0,
    });
    expect((await w.asked(id))[0].status).toBe('CLOSED');
    expect(await w.alerts(donor.id)).toContain(`closed:${id}`);
    expect(
      (await w.call('POST', `/blood-requests/${id}/cancel`, requester)).status,
    ).toBe(409);
  });
});
