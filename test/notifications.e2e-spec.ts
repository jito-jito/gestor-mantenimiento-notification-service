import request from 'supertest';
import { noticeRequest } from './fixtures.js';
import { ADMIN, AUDITOR, SERVICE, TECH, startTestApp } from './test-app.js';

describe('Notification Service /v1/notifications (RF-05)', () => {
  let ctx: Awaited<ReturnType<typeof startTestApp>>;
  beforeEach(async () => (ctx = await startTestApp()));
  afterEach(() => ctx.close());
  const api = () => request(ctx.app.getHttpServer());
  const settle = () => new Promise((r) => setTimeout(r, 50));

  it('lists notices with their deliveries for the admin only', async () => {
    const id = (
      await api()
        .post('/internal/v1/notifications')
        .set(SERVICE)
        .send(noticeRequest())
    ).body.id;
    await settle();
    const list = await api()
      .get('/v1/notifications?status=sent')
      .set(ADMIN)
      .expect(200);
    expect(list.body.total).toBe(1);
    const one = await api()
      .get(`/v1/notifications/${id}`)
      .set(ADMIN)
      .expect(200);
    expect(one.body.deliveries).toHaveLength(1);
    await api().get('/v1/notifications').set(TECH).expect(403);
    await api().get('/v1/notifications').set(AUDITOR).expect(403);
  });

  it('resends a failed notice manually', async () => {
    ctx.mail.outcomes = ['timeout'];
    const id = (
      await api()
        .post('/internal/v1/notifications')
        .set(SERVICE)
        .send(noticeRequest())
    ).body.id;
    await settle();
    expect(
      (await api().get(`/v1/notifications/${id}`).set(ADMIN)).body.status,
    ).toBe('uncertain');
    const resent = await api()
      .post(`/v1/notifications/${id}/resend`)
      .set(ADMIN)
      .expect(200);
    expect(resent.body).toMatchObject({ status: 'sent' });
    expect(
      resent.body.deliveries.map((d: { status: string }) => d.status),
    ).toEqual(['uncertain', 'sent']);
  });

  it('creates a manual notice, edits it with version and annuls another', async () => {
    ctx.mail.outcomes = ['fail'];
    const created = await api()
      .post('/v1/notifications')
      .set(ADMIN)
      .send({
        recipient: 'equipo@planta.cl',
        subject: 'Corte de energía',
        body: 'Mañana a las 8:00 se corta la energía.',
      })
      .expect(201);
    await settle();
    await api()
      .put(`/v1/notifications/${created.body.id}`)
      .set(ADMIN)
      .send({
        recipient: 'todos@planta.cl',
        subject: 'Corte de energía',
        body: 'Mañana a las 9:00.',
        version: 1,
      })
      .expect(200);
    await api()
      .put(`/v1/notifications/${created.body.id}`)
      .set(ADMIN)
      .send({
        recipient: 'x@planta.cl',
        subject: 'Otro asunto',
        body: 'Otro texto',
        version: 1,
      })
      .expect(409);
    await api()
      .delete(`/v1/notifications/${created.body.id}`)
      .set(ADMIN)
      .send({ reason: 'Se suspendió el corte' })
      .expect(204);
    expect(
      (await api().get(`/v1/notifications/${created.body.id}`).set(ADMIN)).body,
    ).toMatchObject({
      status: 'cancelled',
      cancellationReason: 'Se suspendió el corte',
    });
    await api()
      .post(`/v1/notifications/${created.body.id}/resend`)
      .set(ADMIN)
      .expect(422);
  });
});
