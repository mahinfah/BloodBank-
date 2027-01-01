import { lastMonths, type Chart } from '../src/dashboard/chart.js';
import {
  BloodGroup,
  ComponentType,
  InventoryThreshold,
  Role,
} from '../src/db/index.js';
import { World, type Person } from './support/world.js';

describe('Dashboard charts', () => {
  let w: World;
  beforeEach(async () => {
    w = await World.create();
  });
  afterEach(() => w.destroy());

  const charts = async (role: string, who: Person, query = '') => {
    const body = await w.ok('GET', `/dashboard/${role}${query}`, who);
    return body.charts as Chart[];
  };
  /** The numbers of one series as { label: number }, without the zeros. */
  const numbers = (all: Chart[], id: string, series: string) => {
    const chart = all.find((c) => c.id === id)!;
    const { data } = chart.series.find((s) => s.name === series)!;
    return Object.fromEntries(
      chart.labels.map((l, i) => [l, data[i]]).filter(([, n]) => n !== 0),
    );
  };
  const thisMonth = () => lastMonths(1)[0];

  it('gives every role at least two types of charts, complete even without data', async () => {
    const people = {
      donor: await w.person(Role.DONOR),
      requester: await w.person(Role.REQUESTER),
      staff: await w.staff((await w.hospital()).id),
      admin: await w.person(Role.ADMIN),
    };
    for (const [role, who] of Object.entries(people)) {
      const all = await charts(role, who);
      expect(new Set(all.map((c) => c.type)).size, role).toBeGreaterThan(1);
      for (const chart of all)
        for (const s of chart.series) {
          expect(s.data, chart.id).toHaveLength(chart.labels.length);
          expect(s.data.every((n) => n === 0)).toBe(true);
        }
    }
  });

  it('shows one real case the same way to all four roles, and to nobody else', async () => {
    const hospital = await w.hospital();
    const other = await w.hospital(24.9, 91.87, 'Far');
    const staff = await w.staff(hospital.id);
    const donor = await w.donor(BloodGroup.B_POS);
    const requester = await w.requester();
    const admin = await w.person(Role.ADMIN);
    await w.stock(hospital.id, BloodGroup.A_POS, 5);
    await w.stock(hospital.id, BloodGroup.A_POS, 9, ComponentType.PLASMA);
    await w.db.manager.save(
      w.db.manager.create(InventoryThreshold, {
        hospitalId: hospital.id,
        bloodGroup: BloodGroup.O_NEG,
        componentType: ComponentType.RED_CELLS,
        minUnits: 4,
      }),
    );

    // Three units needed: one is donated, two are still missing.
    const id = await w.send(requester, hospital.id, BloodGroup.B_POS, {
      unitsNeeded: 3,
    });
    // Not approved yet, so it is no proven need.
    expect(
      numbers(await charts('admin', admin), 'need-and-stock', 'Still needed'),
    ).toEqual({});
    await w.ok('PATCH', `/blood-requests/${id}/verify`, staff, {});
    await w.ok('POST', `/donors/me/requests/${id}/respond`, donor, {
      accept: true,
    });
    await w.ok('POST', '/donations', staff, {
      donorId: donor.id,
      componentType: 'RED_CELLS',
      units: 1,
      requestId: id,
    });
    // A second request, covered by two held units.
    const held = await w.send(requester, hospital.id, BloodGroup.A_POS, {
      unitsNeeded: 2,
    });
    await w.ok('PATCH', `/blood-requests/${held}/verify`, staff, {});

    const now = thisMonth();
    const d = await charts('donor', donor);
    expect(numbers(d, 'my-donations', 'Donated')).toEqual({ [now]: 1 });
    expect(numbers(d, 'my-answers', 'Total')).toEqual({ Donated: 1 });

    const r = await charts('requester', requester);
    expect(numbers(r, 'needed-and-received', 'Needed')).toEqual({ [now]: 5 });
    expect(numbers(r, 'needed-and-received', 'Received')).toEqual({ [now]: 1 });
    expect(numbers(r, 'my-requests', 'Total')).toEqual({
      'Blood reserved': 1,
      'Searching for donors': 1,
    });

    const s = await charts('staff', staff);
    expect(numbers(s, 'stock-by-group', 'Free')).toEqual({ 'A+': 3 });
    expect(numbers(s, 'stock-by-group', 'On hold')).toEqual({ 'A+': 2 });
    expect(numbers(s, 'stock-by-group', 'Minimum')).toEqual({ 'O-': 4 });
    expect(numbers(s, 'stock-movement', 'In')).toEqual({ [now]: 1 });
    expect(numbers(s, 'stock-movement', 'Out')).toEqual({ [now]: 1 });
    expect(numbers(s, 'hospital-requests', 'Total')).toEqual({
      'Blood reserved': 1,
      'Searching for donors': 1,
    });
    const plasma = await charts('staff', staff, '?componentType=PLASMA');
    expect(numbers(plasma, 'stock-by-group', 'Free')).toEqual({ 'A+': 9 });

    const a = await charts('admin', admin);
    expect(numbers(a, 'requests-by-month', 'New')).toEqual({ [now]: 2 });
    expect(numbers(a, 'need-and-stock', 'Still needed')).toEqual({ 'B+': 2 });
    expect(numbers(a, 'need-and-stock', 'Free stock')).toEqual({ 'A+': 3 });
    expect(numbers(a, 'donors-by-group', 'Donors')).toEqual({ 'B+': 1 });

    // Handing over the held units fulfils the second request.
    const holds = await w.ok('GET', '/stock-holds', staff);
    await w.ok('POST', `/stock-holds/${holds.data[0].id}/hand-over`, staff);
    expect(
      numbers(await charts('admin', admin), 'requests-by-month', 'Fulfilled'),
    ).toEqual({ [now]: 1 });
    expect(
      numbers(
        await charts('requester', requester),
        'needed-and-received',
        'Received',
      ),
    ).toEqual({ [now]: 3 });

    // The same roles elsewhere see none of it.
    const strangers: [string, Person][] = [
      ['donor', await w.donor(BloodGroup.AB_NEG)],
      ['requester', await w.requester('Someone Else')],
      ['staff', await w.staff(other.id)],
    ];
    for (const [role, who] of strangers)
      for (const chart of await charts(role, who))
        for (const series of chart.series)
          expect(
            series.data.every((n) => n === 0),
            chart.id,
          ).toBe(true);
  });

  it('leaves out a voided donation and a cancelled request', async () => {
    const hospital = await w.hospital();
    const staff = await w.staff(hospital.id);
    const donor = await w.donor(BloodGroup.B_POS);
    const donation = await w.ok('POST', '/donations', staff, {
      donorId: donor.id,
      componentType: 'RED_CELLS',
      units: 1,
    });
    await w.ok('DELETE', `/donations/${donation.id}`, staff);
    const s = await charts('staff', staff);
    expect(numbers(s, 'stock-movement', 'In')).toEqual({});
    expect(numbers(s, 'stock-movement', 'Out')).toEqual({});
    expect(
      numbers(await charts('donor', donor), 'my-donations', 'Donated'),
    ).toEqual({});

    const requester = await w.requester();
    const id = await w.send(requester, hospital.id, BloodGroup.B_POS);
    await w.ok('POST', `/blood-requests/${id}/cancel`, requester);
    const r = await charts('requester', requester);
    expect(numbers(r, 'needed-and-received', 'Needed')).toEqual({});
    expect(numbers(r, 'my-requests', 'Total')).toEqual({ Cancelled: 1 });
  });

  it('uses months in Bangladesh and starts at the first day of the period', async () => {
    const hospital = await w.hospital();
    const donor = await w.donor(BloodGroup.B_POS);
    const months = lastMonths(3);
    const start = new Date(`${months[0]}-01T00:00:00+06:00`).getTime();
    // One second before the period, and its first second, which is still the old month in UTC.
    for (const [units, at] of [
      [2, start - 1000],
      [1, start],
    ])
      await w.db.query(
        'INSERT INTO donations (donor_id, hospital_id, units, donated_at) VALUES ($1, $2, $3, $4)',
        [donor.id, hospital.id, units, new Date(at)],
      );
    const body = await w.ok('GET', '/dashboard/donor?months=3', donor);
    expect(body).toMatchObject({ from: months[0], to: months[2] });
    expect(body.charts[0].labels).toEqual(months);
    expect(numbers(body.charts, 'my-donations', 'Donated')).toEqual({
      [months[0]]: 1,
    });
    for (const bad of ['2', '25', 'x', '3.5'])
      expect(
        (await w.call('GET', `/dashboard/donor?months=${bad}`, donor)).status,
      ).toBe(400);
  });
});
