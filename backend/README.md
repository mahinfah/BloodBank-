# Blood bank backend

The API for four roles: donor, requester, hospital staff and admin. It follows the final backend design of 28 December 2026.

It is built with NestJS, TypeORM, and PostgreSQL with PostGIS. It started from the team project [BloodLink](https://github.com/mtahmid07/BloodLink) (commit 48be422) by Torikul, Tahmid, Mahin and Frank. The stock, donation and camp modules come from there. The login, requests, matching, holds, circles, alerts and background jobs are new or rewritten.

## Before real use

1. **A blood bank must confirm the medical rules:** the waiting periods (120 days for men, 180 for women), age, weight and the blood group tables. The rules can be changed with `PUT /settings/{key}`. The group tables are in `src/matching/compatibility.ts`.
2. **An SMS provider must be connected** in `src/auth/phone.service.ts`. Until then, phone codes appear only in the server log on a development computer, so nobody can verify a phone in production.
3. **Email and web alerts need their own keys** in `.env`. Without them, alerts are saved but marked as skipped.
4. There is no general limit on sign-in attempts yet. Add one at the host or in the app.

## Start it

You need Node.js 22.12 or newer, and PostgreSQL with the PostGIS extension.

```bash
npm ci
cp .env.example .env      # then fill in your own values
npm run db:migrate        # creates all 26 tables in an empty database
npm run admin:create      # creates the first admin, once
npm run seed              # optional demo data, never in production
npm run start:dev
```

The API runs on `http://localhost:3000`. The list of routes is on `http://localhost:3000/api`.

## Where the donor's unique features are

| Feature | What the donor gets | Code |
| --- | --- | --- |
| Stock first | Donors are not disturbed when a hospital already has the blood | `holdUnits` in `src/matching/stock-search.service.ts` |
| Small rounds | Five donors are asked at a time, then the distance grows | `runRound` in `src/matching/request-flow.service.ts` |
| Fair order | Circle members, then the exact blood group, then the nearest | `find` in `src/matching/donor-search.service.ts` |
| Standby donor | If a donor withdraws, the standby takes the place at once | `balanceDonors` in `src/matching/request-flow.service.ts`, `withdraw` in `src/donors/donor-requests.service.ts` |
| One promise at a time | A donor cannot be promised to two patients | `uq_response_one_commitment` in `src/db/request-response.entity.ts` |
| Private phone number | Shown only after both people agree, and every view is logged | `contact` and `assertBothAgreed` in `src/donors/donor-requests.service.ts` |
| Private place | The home is rounded to about 1 km before it is saved | `setLocation` in `src/donors/donors.service.ts` |
| Ready-again date | The donor sees the date and gets one reminder | `checkEligibility` in `src/donors/eligibility.service.ts`, `readyAgain` in `src/jobs/jobs.service.ts` |
| Donor circles | Regular donors take turns for a patient who needs blood often | `src/donor-circles/donor-circles.service.ts` |

## How a request moves

`PENDING_VERIFICATION` → `OPEN` → `STOCK_HELD` or `SEARCHING` → `MATCHED` → `FULFILLED`. It can also end as `CANCELLED` or `EXPIRED`.

Only `src/matching/request-flow.service.ts` changes the stage. It works the stage out from what is given, held and promised, while the request row is locked.

## Decisions made while coding

- **The job queue is the data itself.** Each job is a saved time on its own row, such as `next_round_at`. It is written together with the change that needs it, so a restart loses nothing. See `src/jobs/jobs.service.ts`.
- **Whole blood is matched more strictly than red cells.** It also carries plasma, so the ABO letter must be the same. The design listed only the red cell table.
- **Platelets and plasma match the exact group only,** and donors are not asked for them.
- **No stated gender means the longer waiting period,** which is the safer choice.
- **A hold that ends is not repeated on the same stock** for the same request. Otherwise unused units would stay locked.
- **Two routes were added** that the design needed but did not list: `POST /auth/phone/confirm` and `POST /donor-circles/{id}/invite`.
- **Alerts are sent at least once.** An alert is saved once per person and event. If the server stops in the middle of sending, that one may arrive twice.

## Tests

```bash
npm test                  # rules only, no database needed
TEST_DB_USER=postgres TEST_DB_PASSWORD=your_password npm run test:e2e
```

The second command creates a new database for each test file and removes it afterwards. `test/journeys.e2e-spec.ts` holds the journeys from the design, and `test/roles.e2e-spec.ts` checks every route against every role.
