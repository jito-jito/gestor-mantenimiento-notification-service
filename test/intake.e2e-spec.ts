import request from 'supertest';
import { ADMIN, SERVICE, startTestApp } from './test-app.js';

export const noticeRequest = (requestId = 'req-1') => ({
  request_id: requestId,
  notification_type: 'maintenance.ticket.assigned',
  occurred_at: '2026-12-12T15:00:00Z',
  reference_type: 'ticket',
  reference_id: '00000000-0000-4000-8000-000000000001',
  asset_id: '00000000-0000-4000-8000-000000000002',
  recipient_user_id: '00000000-0000-4000-8000-000000000003',
  recipient_email: 'luis@planta.cl',
  recipient_name: 'Luis',
  data: {
    ticketCode: 'INC-1001',
    title: 'Fuga de aceite',
    priority: 'URGENT',
    assetCode: 'ACT-0001',
    assetName: 'Compresor',
  },
});

describe('Notification Service /internal/v1/notifications (Maintenance → Notification)', () => {
  let ctx: Awaited<ReturnType<typeof startTestApp>>;
  beforeEach(async () => (ctx = await startTestApp()));
  afterEach(() => ctx.close());
  const api = () => request(ctx.app.getHttpServer());

  it('accepts a notice (202) and renders the Spanish e-mail', async () => {
    const res = await api()
      .post('/internal/v1/notifications')
      .set(SERVICE)
      .send(noticeRequest())
      .expect(202);
    expect(res.body).toMatchObject({ status: 'pending' });
    const rows = await ctx.db.query.notifications.findMany();
    expect(rows[0]).toMatchObject({
      recipient: 'luis@planta.cl',
      subject: 'Te asignaron la incidencia INC-1001: Fuga de aceite',
    });
    expect(rows[0].body).toContain('Compresor');
  });

  it('is idempotent by request_id: the retry gets 200 and no second notice', async () => {
    const first = await api()
      .post('/internal/v1/notifications')
      .set(SERVICE)
      .send(noticeRequest())
      .expect(202);
    const again = await api()
      .post('/internal/v1/notifications')
      .set(SERVICE)
      .send(noticeRequest())
      .expect(200);
    expect(again.body.id).toBe(first.body.id);
    expect(await ctx.db.query.notifications.findMany()).toHaveLength(1);
  });

  it('rejects an invalid request (400) and callers without the service key (401)', async () => {
    await api()
      .post('/internal/v1/notifications')
      .set(SERVICE)
      .send({ ...noticeRequest(), recipient_email: 'no-es-correo' })
      .expect(400);
    await api()
      .post('/internal/v1/notifications')
      .set(ADMIN)
      .send(noticeRequest())
      .expect(401);
  });
});
