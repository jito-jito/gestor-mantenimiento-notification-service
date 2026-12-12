/** A valid body for POST /internal/v1/notifications (architecture 6.2). */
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
