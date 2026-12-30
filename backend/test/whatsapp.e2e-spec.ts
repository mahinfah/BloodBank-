import { createHmac } from 'node:crypto';
import request from 'supertest';
import { envSchema } from '../src/config/env.js';
import { Role } from '../src/db/index.js';
import { World, type Person } from './support/world.js';

const SECRET = 'test-app-secret-1234';
const TOKEN = 'test-verify-token-1234';

describe('Free phone check through WhatsApp', () => {
  let w: World;
  let donor: Person;

  beforeAll(async () => {
    w = await World.create({
      PHONE_CHECK: 'whatsapp',
      WHATSAPP_NUMBER: '8801900000000',
      WHATSAPP_APP_SECRET: SECRET,
      WHATSAPP_VERIFY_TOKEN: TOKEN,
    });
  });
  afterAll(() => w.destroy());
  beforeEach(async () => {
    donor = await w.person(Role.DONOR, 'Whats App', false);
  });

  const start = async (who = donor) => {
    const body = await w.ok('POST', '/auth/phone/start', who);
    return { ...body, text: new URL(body.link).searchParams.get('text')! };
  };
  const status = (who = donor) => w.ok('GET', '/auth/phone/status', who);

  /** The same shape as in Meta's documentation. */
  const payload = (text: string, from?: string) => ({
    object: 'whatsapp_business_account',
    entry: [
      {
        id: '1',
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              messages: [
                {
                  ...(from ? { from } : {}),
                  from_user_id: 'BD.1',
                  id: 'wamid.1',
                  timestamp: '1798600000',
                  type: 'text',
                  text: { body: text },
                },
              ],
            },
          },
        ],
      },
    ],
  });
  const deliver = (body: unknown, secret = SECRET) => {
    const raw = JSON.stringify(body);
    return request(w.app.getHttpServer())
      .post('/webhooks/whatsapp')
      .set('Content-Type', 'application/json')
      .set(
        'X-Hub-Signature-256',
        `sha256=${createHmac('sha256', secret).update(raw).digest('hex')}`,
      )
      .send(raw);
  };
  const digits = (p: Person) => p.phone.slice(1);

  it('verifies the phone when its owner sends the code, also if Meta repeats it', async () => {
    const { text, link } = await start();
    expect(link).toMatch(/^https:\/\/wa\.me\/8801900000000\?text=/);
    expect(await status()).toEqual({ verified: false, problem: null });
    const message = payload(text, digits(donor));
    expect((await deliver(message)).status).toBe(200);
    expect(await status()).toEqual({ verified: true, problem: null });
    expect((await deliver(message)).status).toBe(200);
  });

  it('does not verify from another phone, but the right phone can still try', async () => {
    const { text } = await start();
    await deliver(payload(text, '8801799999999')).expect(200);
    expect(await status()).toEqual({
      verified: false,
      problem: 'OTHER_NUMBER',
    });
    await deliver(payload(text, digits(donor))).expect(200);
    expect(await status()).toEqual({ verified: true, problem: null });
  });

  it('says so when WhatsApp hides the number', async () => {
    const { text } = await start();
    await deliver(payload(text)).expect(200);
    expect(await status()).toEqual({
      verified: false,
      problem: 'HIDDEN_NUMBER',
    });
  });

  it('refuses a message that Meta did not sign', async () => {
    const { text } = await start();
    const message = payload(text, digits(donor));
    await deliver(message, 'someone-elses-secret').expect(403);
    await request(w.app.getHttpServer())
      .post('/webhooks/whatsapp')
      .send(message)
      .expect(403);
    expect((await status()).verified).toBe(false);
  });

  it('does not accept the shown code when it is typed in', async () => {
    await start();
    for (const code of ['123456', '000000']) {
      const res = await w.call('POST', '/auth/phone/confirm', donor, { code });
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/WhatsApp/);
    }
    expect((await status()).verified).toBe(false);
  });

  it('refuses an expired code and never stores the code', async () => {
    const { text } = await start();
    const rows = await w.db.query(
      'SELECT * FROM phone_verifications WHERE user_id = $1',
      [donor.id],
    );
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain(text.split('BB-')[1]);
    await w.db.query(
      "UPDATE phone_verifications SET expires_at = now() - interval '1 second' WHERE user_id = $1",
      [donor.id],
    );
    await deliver(payload(text, digits(donor))).expect(200);
    expect((await status()).verified).toBe(false);
  });

  it('ignores other messages and strange content', async () => {
    for (const body of [
      payload('Hello', digits(donor)),
      {
        entry: [{ changes: [{ field: 'messages', value: { statuses: [] } }] }],
      },
      { entry: 'x' },
      { entry: [null, { changes: [null] }] },
      [],
    ])
      await deliver(body).expect(200);
  });

  it('accepts a large delivery', async () => {
    const { text } = await start();
    const body = payload(text, digits(donor));
    await deliver({ ...body, filler: 'x'.repeat(2_000_000) }).expect(200);
    expect((await status()).verified).toBe(true);
  });

  it('answers the connection test only for the right token', async () => {
    const connect = (token: string) =>
      request(w.app.getHttpServer()).get('/webhooks/whatsapp').query({
        'hub.mode': 'subscribe',
        'hub.challenge': '1158201444',
        'hub.verify_token': token,
      });
    const good = await connect(TOKEN);
    expect([good.status, good.text]).toEqual([200, '1158201444']);
    expect(good.headers['content-type']).toMatch(/text\/plain/);
    expect((await connect('wrong')).status).toBe(403);
  });

  it('refuses to start with missing WhatsApp settings, or console in production', () => {
    const base = {
      NODE_ENV: 'production',
      DB_HOST: 'x',
      DB_USER: 'x',
      DB_PASSWORD: 'x',
      DB_NAME: 'x',
      JWT_SECRET: 'x'.repeat(32),
    };
    const error = (more: object) =>
      envSchema.validate({ ...base, ...more }).error?.message;
    expect(error({})).toBeUndefined();
    expect(error({ PHONE_CHECK: 'console' })).toMatch(/PHONE_CHECK/);
    expect(error({ PHONE_CHECK: 'whatsapp' })).toMatch(/WHATSAPP_NUMBER/);
    expect(
      error({
        PHONE_CHECK: 'whatsapp',
        WHATSAPP_NUMBER: '8801900000000',
        WHATSAPP_APP_SECRET: SECRET,
        WHATSAPP_VERIFY_TOKEN: TOKEN,
      }),
    ).toBeUndefined();
  });
});
