import { eq, sql } from 'drizzle-orm';
import request from 'supertest';
import { emailDeliveries, notifications } from '../src/db/schema.js';
import { DispatcherService } from '../src/notifications/dispatcher.service.js';
import { noticeRequest } from './fixtures.js';
import { ADMIN, SERVICE, startTestApp } from './test-app.js';

describe('Notification Service e-mail dispatch (architecture 6.5)', () => {
  let ctx: Awaited<ReturnType<typeof startTestApp>>;
  let dispatcher: DispatcherService;
  beforeEach(async () => {
    ctx = await startTestApp();
    dispatcher = ctx.app.get(DispatcherService);
  });
  afterEach(() => ctx.close());
  const api = () => request(ctx.app.getHttpServer());
  const receive = async () =>
    (
      await api()
        .post('/internal/v1/notifications')
        .set(SERVICE)
        .send(noticeRequest())
        .expect(202)
    ).body.id as string;
  const notice = async (id: string) =>
    (
      await ctx.db.select().from(notifications).where(eq(notifications.id, id))
    )[0];
  const deliveries = (id: string) =>
    ctx.db
      .select()
      .from(emailDeliveries)
      .where(eq(emailDeliveries.notificationId, id))
      .orderBy(emailDeliveries.attempt);
  const makeDue = (id: string) =>
    ctx.db
      .update(notifications)
      .set({ nextAttemptAt: sql`now() - interval '1 second'` })
      .where(eq(notifications.id, id));
  const settle = () => new Promise((r) => setTimeout(r, 50));

  it('sends a received notice and records the delivery', async () => {
    const id = await receive();
    await settle();
    expect(await notice(id)).toMatchObject({ status: 'sent', attempts: 1 });
    expect(ctx.mail.sent[0]).toMatchObject({
      to: 'luis@planta.cl',
      idempotencyKey: id,
    });
    expect(await deliveries(id)).toEqual([
      expect.objectContaining({
        attempt: 1,
        status: 'sent',
        providerMessageId: 'fake-1',
      }),
    ]);
  });

  it('retries a failed send with backoff and ends failed after 3 attempts', async () => {
    ctx.mail.outcomes = ['fail', 'fail', 'fail'];
    const id = await receive();
    await settle();
    expect(await notice(id)).toMatchObject({ status: 'pending', attempts: 1 });
    await makeDue(id);
    await dispatcher.dispatch();
    await makeDue(id);
    await dispatcher.dispatch();
    expect(await notice(id)).toMatchObject({ status: 'failed', attempts: 3 });
    expect((await deliveries(id)).map((d) => d.status)).toEqual([
      'failed',
      'failed',
      'failed',
    ]);
  });

  it('marks a timeout as uncertain and does not retry it on its own', async () => {
    ctx.mail.outcomes = ['timeout'];
    const id = await receive();
    await settle();
    expect(await notice(id)).toMatchObject({ status: 'uncertain' });
    await makeDue(id);
    expect(await dispatcher.dispatch()).toBe(0);
  });

  it('H10: a notice cannot be annulled while it is being sent', async () => {
    let annulDuringSend: number | undefined;
    let title: string | undefined;
    ctx.mail.duringSend = async (m) => {
      const res = await api()
        .delete(`/v1/notifications/${m.idempotencyKey}`)
        .set(ADMIN)
        .send({ reason: 'Ya no aplica' });
      annulDuringSend = res.status;
      title = res.body.title;
    };
    const id = await receive();
    await settle();
    expect(annulDuringSend).toBe(409);
    expect(title).toBe('El aviso se está enviando en este momento');
    expect(await notice(id)).toMatchObject({ status: 'sent' });
  });

  it('H10: an annulment that slips in during the send is not overwritten', async () => {
    ctx.mail.duringSend = async (m) => {
      // Simulates the instant race the API check cannot see.
      await ctx.db
        .update(notifications)
        .set({ status: 'cancelled', cancellationReason: 'Carrera' })
        .where(eq(notifications.id, m.idempotencyKey));
    };
    const id = await receive();
    await settle();
    expect(await notice(id)).toMatchObject({ status: 'cancelled' });
    expect(await deliveries(id)).toEqual([
      expect.objectContaining({ status: 'sent' }),
    ]);
  });
});
