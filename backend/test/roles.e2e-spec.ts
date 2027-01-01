import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Role } from '../src/db/index.js';
import { World, type Person } from './support/world.js';

const { ADMIN: A, HOSPITAL_STAFF: S, DONOR: D, REQUESTER: R } = Role;
const ALL = [A, S, D, R];

/** Written by hand on purpose. A new route, or a changed permission, fails this test until it is listed. */
const ROUTES: Record<string, Role[] | 'public'> = {
  'GET /health': 'public',
  'POST /auth/donor/register': 'public',
  'POST /auth/requester/register': 'public',
  'POST /auth/staff/register': 'public',
  'POST /auth/login': 'public',
  'GET /webhooks/whatsapp': 'public',
  'POST /webhooks/whatsapp': 'public',
  'POST /auth/phone/start': ALL,
  'POST /auth/phone/confirm': ALL,
  'GET /auth/phone/status': ALL,
  'POST /push/subscribe': ALL,
  'DELETE /push/subscribe': ALL,
  'POST /abuse-reports': [D, R],
  'GET /abuse-reports': [A],
  'POST /abuse-reports/{id}/resolve': [A],
  'POST /blocks': [D, R],
  'GET /blocks': [D, R],
  'DELETE /blocks/{id}': [D, R],
  'POST /donors/me': [D],
  'GET /donors/me': [D],
  'PATCH /donors/me': [D],
  'DELETE /donors/me': [D],
  'PUT /donors/me/location': [D],
  'GET /donors/me/eligibility': [D],
  'GET /donors/me/donations': [D],
  'GET /donors/me/requests': [D],
  'POST /donors/me/requests/{id}/respond': [D],
  'POST /donors/me/requests/{id}/withdraw': [D],
  'GET /donors/me/requests/{id}/contact': [D],
  'GET /donors/me/circles': [D],
  'POST /donors/me/circles/{id}/respond': [D],
  'POST /camp-registrations': [D],
  'GET /camp-registrations/me': [D],
  'DELETE /camp-registrations/{campId}': [D],
  'POST /patients': [R],
  'GET /patients': [R],
  'GET /patients/{id}': [R],
  'PATCH /patients/{id}': [R],
  'DELETE /patients/{id}': [R],
  'POST /blood-requests': [R],
  'GET /blood-requests': [R, S, A],
  'GET /blood-requests/{id}': [R, S, A],
  'PATCH /blood-requests/{id}': [R],
  'GET /blood-requests/{id}/progress': [R, S, A],
  'POST /blood-requests/{id}/cancel': [R],
  'GET /blood-requests/{id}/donors/{responseId}/contact': [R],
  'PATCH /blood-requests/{id}/verify': [S, A],
  'PATCH /blood-requests/{id}/reject': [S, A],
  'POST /request-notes': [R, S, A],
  'GET /request-notes': [R, S, A],
  'PATCH /request-notes/{id}': [R, S, A],
  'DELETE /request-notes/{id}': [R, S, A],
  'POST /request-reviews': [R],
  'GET /request-reviews': [R, S, A],
  'POST /donor-circles': [R],
  'GET /donor-circles': [R],
  'PATCH /donor-circles/{id}': [R],
  'DELETE /donor-circles/{id}': [R],
  'POST /donor-circles/{id}/invite': [R],
  'GET /stock-holds': [S, A],
  'POST /stock-holds/{id}/hand-over': [S, A],
  'POST /stock-holds/{id}/release': [S, A],
  'GET /blood-inventory': [S, A],
  'GET /blood-inventory/low-stock': [S, A],
  'GET /blood-inventory/{id}': [S, A],
  'POST /blood-inventory': [S, A],
  'PATCH /blood-inventory/{id}': [S, A],
  'DELETE /blood-inventory/{id}': [S, A],
  'GET /inventory-thresholds': [S, A],
  'GET /inventory-thresholds/{id}': [S, A],
  'POST /inventory-thresholds': [S, A],
  'PATCH /inventory-thresholds/{id}': [S, A],
  'DELETE /inventory-thresholds/{id}': [S, A],
  'GET /inventory-transactions': [S, A],
  'GET /inventory-transactions/{id}': [S, A],
  'POST /donations': [S, A],
  'GET /donations': [S, A],
  'GET /donations/{id}': [S, A],
  'PATCH /donations/{id}': [S, A],
  'DELETE /donations/{id}': [S, A],
  'GET /donation-camps': [S, A, D],
  'GET /donation-camps/{id}': [S, A, D],
  'POST /donation-camps': [S, A],
  'PATCH /donation-camps/{id}': [S, A],
  'DELETE /donation-camps/{id}': [S, A],
  'GET /donation-camps/{id}/registrations': [S, A],
  'PATCH /donation-camps/{id}/registrations/{registrationId}': [S, A],
  'GET /hospitals': ALL,
  'POST /hospitals': [A],
  'PATCH /hospitals/{id}': [A],
  'PATCH /hospitals/{id}/verify': [A],
  'GET /hospitals/{id}/staff': [A],
  'POST /hospitals/{id}/staff-invites': [A],
  'PATCH /staff/{id}/revoke': [A],
  'GET /users': [A],
  'PATCH /users/{id}/active': [A],
  'GET /audit-logs': [A],
  'GET /settings': [A],
  'PUT /settings/{key}': [A],
  'GET /admin/stats': [A],
  'GET /dashboard/donor': [D],
  'GET /dashboard/requester': [R],
  'GET /dashboard/staff': [S],
  'GET /dashboard/admin': [A],
};

describe('4. Each role is refused on every other role’s routes', () => {
  let w: World;
  const people = {} as Record<Role, Person>;

  beforeAll(async () => {
    w = await World.create();
    people[A] = await w.person(A);
    people[S] = await w.staff((await w.hospital()).id);
    people[D] = await w.person(D);
    people[R] = await w.person(R);
  });
  afterAll(() => w.destroy());

  it('lists every route the app has', () => {
    const doc = SwaggerModule.createDocument(
      w.app,
      new DocumentBuilder().build(),
    );
    const found = Object.entries(doc.paths).flatMap(([path, methods]) =>
      Object.keys(methods).map((m) => `${m.toUpperCase()} ${path}`),
    );
    expect(found.sort()).toEqual(Object.keys(ROUTES).sort());
  });

  it.each(Object.entries(ROUTES))('%s', async (route, allowed) => {
    const [method, template] = route.split(' ');
    const path = template.replace(/\{\w+\}/g, '999999');
    if (allowed === 'public') {
      expect((await w.call(method, path)).status).not.toBe(401);
      return;
    }
    expect((await w.call(method, path)).status).toBe(401);
    for (const role of ALL) {
      const { status, body } = await w.call(method, path, people[role]);
      if (allowed.includes(role)) {
        // Allowed people get past the door. What happens inside depends on the data.
        expect(
          [401, 403, 500],
          `${role} ${JSON.stringify(body)}`,
        ).not.toContain(status);
      } else {
        expect(status, role).toBe(403);
      }
    }
  });
});
