import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { BloodGroup, RequestStatus, ResponseStatus } from '../db/index.js';
import { column, lastMonths, type Chart, type Row } from './chart.js';
import type { ChartPeriodDto, StockChartDto } from './dashboard.dto.js';

const GROUPS = Object.values(BloodGroup);

// The order is fixed, so each slice can keep its colour.
const STAGES: Record<RequestStatus, string> = {
  [RequestStatus.PENDING_VERIFICATION]: 'Waiting for approval',
  [RequestStatus.OPEN]: 'Open',
  [RequestStatus.STOCK_HELD]: 'Blood reserved',
  [RequestStatus.SEARCHING]: 'Searching for donors',
  [RequestStatus.MATCHED]: 'Donors found',
  [RequestStatus.FULFILLED]: 'Fulfilled',
  [RequestStatus.CANCELLED]: 'Cancelled',
  [RequestStatus.EXPIRED]: 'Expired',
};
const ANSWERS: Record<ResponseStatus, string> = {
  [ResponseStatus.ASKED]: 'Waiting for your answer',
  [ResponseStatus.ACCEPTED]: 'Accepted',
  [ResponseStatus.STANDBY]: 'On standby',
  [ResponseStatus.DONATED]: 'Donated',
  [ResponseStatus.DECLINED]: 'Declined',
  [ResponseStatus.WITHDRAWN]: 'Withdrawn',
  [ResponseStatus.CLOSED]: 'No longer needed',
};

/** The calendar month in Bangladesh, whatever time zone the database uses. */
const month = (time: string) =>
  `to_char(${time} AT TIME ZONE 'Asia/Dhaka', 'YYYY-MM')`;

/** Units that reached request r: donated for it, or handed over from stock. */
const RECEIVED = `(
  COALESCE((SELECT sum(d.units_for_request) FROM donations d WHERE d.request_id = r.id), 0)
  + COALESCE((SELECT sum(h.units) FROM stock_holds h
      WHERE h.request_id = r.id AND h.status = 'HANDED_OVER'), 0))`;

@Injectable()
export class DashboardService {
  constructor(private readonly dataSource: DataSource) {}

  async donor(donorId: number, q: ChartPeriodDto) {
    const { months, since } = this.period(q);
    const [donations, answers] = await Promise.all([
      this.rows(
        `SELECT ${month('donated_at')} AS month, sum(units) AS units
         FROM donations WHERE donor_id = $1 AND donated_at >= $2 GROUP BY 1`,
        [donorId, since],
      ),
      this.rows(
        `SELECT status, count(*) AS total FROM request_responses
         WHERE donor_id = $1 AND asked_at >= $2 GROUP BY 1`,
        [donorId, since],
      ),
    ]);
    return this.reply(months, [
      {
        id: 'my-donations',
        type: 'bar',
        title: 'My donations by month',
        unit: 'units',
        labels: months,
        series: [
          {
            name: 'Donated',
            data: column(donations, 'month', months, 'units'),
          },
        ],
      },
      this.shares(
        'my-answers',
        'How requests to me ended',
        'requests',
        ANSWERS,
        answers,
      ),
    ]);
  }

  async requester(requesterId: number, q: ChartPeriodDto) {
    const { months, since } = this.period(q);
    const [stages, units] = await Promise.all([
      this.stages('requester_id', requesterId, since),
      // A cancelled request is left out, because its blood was no longer needed.
      this.rows(
        `SELECT ${month('r.created_at')} AS month,
                sum(r.units_needed) AS needed, sum(${RECEIVED}) AS received
         FROM blood_requests r
         WHERE r.requester_id = $1 AND r.created_at >= $2 AND r.status <> 'CANCELLED'
         GROUP BY 1`,
        [requesterId, since],
      ),
    ]);
    return this.reply(months, [
      this.shares(
        'my-requests',
        'My requests by stage',
        'requests',
        STAGES,
        stages,
      ),
      {
        id: 'needed-and-received',
        type: 'bar',
        title: 'Blood needed and received, by the month of the request',
        unit: 'units',
        labels: months,
        series: [
          { name: 'Needed', data: column(units, 'month', months, 'needed') },
          {
            name: 'Received',
            data: column(units, 'month', months, 'received'),
          },
        ],
      },
    ]);
  }

  async staff(hospitalId: number, q: StockChartDto) {
    const { months, since } = this.period(q);
    const stockOf = [hospitalId, q.componentType];
    const [stock, minimums, movement, stages] = await Promise.all([
      this.rows(
        `SELECT blood_group, units_available - units_on_hold AS free, units_on_hold AS held
         FROM blood_inventory WHERE hospital_id = $1 AND component_type = $2`,
        stockOf,
      ),
      // Read apart from the stock: a minimum can exist before the first unit arrives.
      this.rows(
        `SELECT blood_group, min_units FROM inventory_thresholds
         WHERE hospital_id = $1 AND component_type = $2`,
        stockOf,
      ),
      // A donation recorded by mistake and then voided never happened, so both sides are left out.
      this.rows(
        `SELECT ${month('t.created_at')} AS month,
                sum(t.units) FILTER (WHERE t.type = 'IN') AS "in",
                sum(t.units) FILTER (WHERE t.type = 'OUT') AS "out"
         FROM inventory_transactions t JOIN blood_inventory i ON i.id = t.inventory_id
         WHERE i.hospital_id = $1 AND i.component_type = $2 AND t.created_at >= $3
           AND NOT EXISTS (SELECT 1 FROM inventory_transactions v
             WHERE v.reason = 'VOID' AND v.reference_type = 'DONATION'
               AND t.reference_type = 'DONATION' AND v.reference_id = t.reference_id)
         GROUP BY 1`,
        [...stockOf, since],
      ),
      this.stages('hospital_id', hospitalId, since),
    ]);
    return this.reply(
      months,
      [
        {
          id: 'stock-by-group',
          type: 'bar',
          title: 'Stock now, by blood group',
          unit: 'units',
          labels: GROUPS,
          series: [
            {
              name: 'Free',
              data: column(stock, 'blood_group', GROUPS, 'free'),
            },
            {
              name: 'On hold',
              data: column(stock, 'blood_group', GROUPS, 'held'),
            },
            {
              name: 'Minimum',
              data: column(minimums, 'blood_group', GROUPS, 'min_units'),
            },
          ],
        },
        {
          id: 'stock-movement',
          type: 'line',
          title: 'Units in and out by month',
          unit: 'units',
          labels: months,
          series: [
            { name: 'In', data: column(movement, 'month', months, 'in') },
            { name: 'Out', data: column(movement, 'month', months, 'out') },
          ],
        },
        this.shares(
          'hospital-requests',
          'Requests to this hospital by stage',
          'requests',
          STAGES,
          stages,
        ),
      ],
      q,
    );
  }

  async admin(q: StockChartDto) {
    const { months, since } = this.period(q);
    const [created, fulfilled, needed, stock, donors] = await Promise.all([
      this.rows(
        `SELECT ${month('created_at')} AS month, count(*) AS total
         FROM blood_requests WHERE created_at >= $1 GROUP BY 1`,
        [since],
      ),
      this.rows(
        `SELECT ${month('finished_at')} AS month, count(*) AS total
         FROM blood_requests WHERE status = 'FULFILLED' AND finished_at >= $1 GROUP BY 1`,
        [since],
      ),
      // Only approved requests count, and units already received or on hold do not.
      this.rows(
        `SELECT r.blood_group, sum(GREATEST(0, r.units_needed - ${RECEIVED}
                - COALESCE((SELECT sum(h.units) FROM stock_holds h
                    WHERE h.request_id = r.id AND h.status = 'ACTIVE'), 0))) AS units
         FROM blood_requests r
         WHERE r.status IN ('OPEN','STOCK_HELD','SEARCHING','MATCHED') AND r.component_type = $1
         GROUP BY 1`,
        [q.componentType],
      ),
      this.rows(
        `SELECT i.blood_group, sum(i.units_available - i.units_on_hold) AS units
         FROM blood_inventory i JOIN hospitals h ON h.id = i.hospital_id
         WHERE h.is_verified AND i.component_type = $1 GROUP BY 1`,
        [q.componentType],
      ),
      this.rows(
        `SELECT p.blood_group, count(*) AS total
         FROM donor_profiles p JOIN users u ON u.id = p.user_id
         WHERE u.is_active GROUP BY 1`,
        [],
      ),
    ]);
    return this.reply(
      months,
      [
        {
          id: 'requests-by-month',
          type: 'line',
          title: 'New and fulfilled requests by month',
          unit: 'requests',
          labels: months,
          series: [
            { name: 'New', data: column(created, 'month', months, 'total') },
            {
              name: 'Fulfilled',
              data: column(fulfilled, 'month', months, 'total'),
            },
          ],
        },
        {
          id: 'need-and-stock',
          type: 'bar',
          title: 'Units still needed and free stock now, by blood group',
          unit: 'units',
          labels: GROUPS,
          series: [
            {
              name: 'Still needed',
              data: column(needed, 'blood_group', GROUPS, 'units'),
            },
            {
              name: 'Free stock',
              data: column(stock, 'blood_group', GROUPS, 'units'),
            },
          ],
        },
        {
          id: 'donors-by-group',
          type: 'doughnut',
          title: 'Active donors by blood group',
          unit: 'donors',
          labels: GROUPS,
          series: [
            {
              name: 'Donors',
              data: column(donors, 'blood_group', GROUPS, 'total'),
            },
          ],
        },
      ],
      q,
    );
  }

  private stages(
    owner: 'requester_id' | 'hospital_id',
    id: number,
    since: Date,
  ) {
    return this.rows(
      `SELECT status, count(*) AS total FROM blood_requests
       WHERE ${owner} = $1 AND created_at >= $2 GROUP BY 1`,
      [id, since],
    );
  }

  private shares(
    id: string,
    title: string,
    unit: string,
    names: Record<string, string>,
    rows: Row[],
  ): Chart {
    return {
      id,
      type: 'doughnut',
      title,
      unit,
      labels: Object.values(names),
      series: [
        {
          name: 'Total',
          data: column(rows, 'status', Object.keys(names), 'total'),
        },
      ],
    };
  }

  private period({ months: count }: ChartPeriodDto) {
    const months = lastMonths(count);
    return { months, since: new Date(`${months[0]}-01T00:00:00+06:00`) };
  }

  private reply(months: string[], charts: Chart[], q?: StockChartDto) {
    return {
      from: months[0],
      to: months.at(-1)!,
      ...(q && { componentType: q.componentType }),
      charts,
    };
  }

  private rows(sql: string, values: unknown[]): Promise<Row[]> {
    return this.dataSource.query(sql, values);
  }
}
