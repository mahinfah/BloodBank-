# Blood bank backend

The API for four roles: donor, requester, hospital staff and admin. It follows the final backend design of 28 December 2026.

It is built with NestJS, TypeORM, and PostgreSQL with PostGIS. It started from the team project [BloodLink](https://github.com/mtahmid07/BloodLink) (commit 48be422) by Torikul, Tahmid, Mahin and Frank. The stock, donation and camp modules come from there. The login, requests, matching, holds, circles, alerts and background jobs are new or rewritten.

## Before real use

1. **A blood bank must confirm the medical rules:** the waiting periods (120 days for men, 180 for women), age, weight and the blood group tables. The rules can be changed with `PUT /settings/{key}`. The group tables are in `src/matching/compatibility.ts`.
2. **The WhatsApp phone check must be set up** with your own Meta app and number, as described below. It has been tested with imitation messages only, not with Meta itself.
3. **Email and web alerts need their own keys** in `.env`. Without them, alerts are saved but marked as skipped. Both can be free, see below.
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

## Free providers

Prices and limits were checked on 30 December 2026.

| Need | Free choice | Limit |
| --- | --- | --- |
| Phone check | WhatsApp Cloud API, receiving only | [Meta does not charge for messages from users to businesses](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing) |
| Web alerts | Web push with your own VAPID keys | No account and no fee |
| Email alerts | [Brevo](https://www.brevo.com/products/transactional-email/) over SMTP | 300 emails a day, no card |

### How the WhatsApp phone check works

1. `POST /auth/phone/start` returns a `link`. It opens WhatsApp with a ready message that holds a code.
2. The person presses Send. Meta passes the message and the sender's number to `POST /webhooks/whatsapp`.
3. The phone is verified only if the code is valid **and** the message came from the number in the account.
4. The web app asks `GET /auth/phone/status` until `verified` is true. If it cannot work, `problem` says why:
   - `OTHER_NUMBER`: the message came from a different phone.
   - `HIDDEN_NUMBER`: WhatsApp did not share the number. This can happen to people who have set a WhatsApp username. There is no free way around this yet, so an admin or the team must decide how to help them.

**The server never replies on WhatsApp.** Since 1 October 2026 Meta charges for replies after the first 1,000 a month, and needs a payment method for any reply. The result is shown on the website instead.

### Set up WhatsApp

1. Get a phone number that you own and that can receive an SMS or a call. It must not be in use on WhatsApp.
2. At [developers.facebook.com](https://developers.facebook.com/documentation/business-messaging/whatsapp/get-started), create an app with the use case "Connect with customers through WhatsApp", and add the number to it.
3. Put the API on a public `https://` address with a real certificate. Meta refuses self-signed ones.
4. Fill in the `WHATSAPP_` settings in `.env`, set `PHONE_CHECK=whatsapp`, and start the server.
5. In the app's WhatsApp configuration, enter `https://your-address/webhooks/whatsapp` and your verify token, and subscribe to `messages`.
6. Switch the app to Live mode. Meta does not send some webhooks in Dev mode.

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

## Dashboard charts

Each role has one route that returns all charts of its dashboard. People see their own numbers only, and staff see their own hospital only.

| Route | Bar | Line | Doughnut |
| --- | --- | --- | --- |
| `GET /dashboard/donor` | Donations by month | | How requests to this donor ended |
| `GET /dashboard/requester` | Blood needed and received by month | | Requests by stage |
| `GET /dashboard/staff` | Stock by group: free, on hold, minimum | Units in and out by month | Requests to the hospital by stage |
| `GET /dashboard/admin` | Units still needed and free stock by group | New and fulfilled requests by month | Active donors by group |

Every chart has a `type`, a `title`, `labels`, and `series` with one number per label. For Chart.js, `labels` goes in as it is, and each series becomes a dataset with `name` as its `label`.

- `?months=6` changes the period, from 3 to 24. The normal value is 12. Months follow the calendar in Bangladesh, and a month without data is 0. Charts with "now" or "active" in the title ignore the period.
- `?componentType=PLASMA` changes the kind of blood in the stock charts for staff and admin. The normal value is `RED_CELLS`.

The code is in `src/dashboard/dashboard.service.ts`.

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

## Automatic checks

`.github/workflows/pipeline.yml` runs on every push and pull request: install, lint, type check, test on a temporary PostGIS database, and build. Run the same checks yourself with `npm run lint`, `npm run typecheck`, the two test commands above and `npm run build`.

On `main`, after every check passes, it builds the Docker image `ghcr.io/mahinfah/bloodbank-backend` for Intel/AMD and Arm servers. Deployment is not connected yet, because no host has been chosen.
