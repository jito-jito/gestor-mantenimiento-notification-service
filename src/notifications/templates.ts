/** Spanish e-mail text for each notice type sent by Maintenance (architecture 6.2). */
export function renderNotice(
  type: string,
  name: string,
  data: Record<string, unknown>,
): { subject: string; body: string } {
  const v = (key: string): string => {
    const value = data[key];
    if (value === undefined || value === null) return '';
    return typeof value === 'object'
      ? JSON.stringify(value)
      : String(value as string | number);
  };
  const asset = [v('assetCode'), v('assetName')].filter(Boolean).join(' · ');
  const greeting = `Hola ${name || ''},`.replace(' ,', ',');
  const priority: Record<string, string> = {
    NORMAL: 'Normal',
    URGENT: 'Urgente',
    EMERGENCY: 'Emergencia',
  };
  switch (type) {
    case 'maintenance.ticket.created_urgent':
      return {
        subject: `[${priority[v('priority')] ?? v('priority')}] Nueva incidencia ${v('ticketCode')}: ${v('title')}`,
        body: `${greeting}\n\nSe reportó la incidencia ${v('ticketCode')} con prioridad ${priority[v('priority')] ?? v('priority')} en el activo ${asset}.\n\n${v('title')}\n\nAsígnala desde la plataforma.`,
      };
    case 'maintenance.ticket.assigned':
      return {
        subject: `Te asignaron la incidencia ${v('ticketCode')}: ${v('title')}`,
        body: `${greeting}\n\nSe te asignó la incidencia ${v('ticketCode')} (${priority[v('priority')] ?? v('priority')}) en el activo ${asset}.\n\n${v('title')}\n\nRevísala en «Mis tareas».`,
      };
    case 'maintenance.ticket.closure_decided': {
      const approved = v('decision') === 'APPROVE';
      return {
        subject: `${approved ? 'Cierre aprobado' : 'Cierre rechazado'}: ${v('ticketCode')}`,
        body: `${greeting}\n\nEl cierre de la incidencia ${v('ticketCode')} (${asset}) fue ${approved ? 'aprobado' : 'rechazado'}.${v('reason') ? `\n\nMotivo: ${v('reason')}` : ''}${approved ? '' : '\n\nLa incidencia volvió a «En curso».'}`,
      };
    }
    case 'maintenance.preventive.due_soon':
      return {
        subject: `Mañana vence el preventivo «${v('planName')}»`,
        body: `${greeting}\n\nEl mantenimiento preventivo «${v('planName')}» del activo ${asset} está programado para el ${v('scheduledFor')}.`,
      };
    case 'maintenance.preventive.overdue':
      return {
        subject: `Preventivo vencido: «${v('planName')}»`,
        body: `${greeting}\n\nEl mantenimiento preventivo «${v('planName')}» del activo ${asset}, programado para el ${v('scheduledFor')}, sigue sin ejecutarse.`,
      };
    default:
      return {
        subject: `Aviso de mantenimiento (${type})`,
        body: `${greeting}\n\n${JSON.stringify(data)}`,
      };
  }
}
