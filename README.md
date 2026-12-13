# Gestor de Mantenimiento — Notification Service

Avisos por correo con registro de entregas y reenvío manual (RF-05). NestJS 12 + Drizzle ORM sobre PostgreSQL 18. Dueño del esquema `notifications`; puerto 3003.

## Uso

```bash
cp .env.example .env    # DATABASE_URL apunta al PostgreSQL de docker compose (repo plataforma)
npm install
npm run start:dev       # aplica las migraciones al iniciar
npm test                # unitarias
npm run test:e2e        # API completa contra PostgreSQL en memoria (PGlite), sin Docker
npm run build
```

Health checks: `GET /health/live` y `GET /health/ready` (verifica la base).

## Estado

| RF | Endpoints |
| --- | --- |
| RF-05 avisos (ADMIN) | `GET/POST /v1/notifications` (`?status=pending|sent|failed|uncertain|cancelled`), `GET/PUT/DELETE /v1/notifications/{id}` (DELETE = anulación), `POST …/{id}/resend` |
| Interno | `POST /internal/v1/notifications` para Maintenance, con `X-Internal-Key`. Idempotente por `request_id`: 202 si es nuevo, 200 si ya existía |

- El aviso se arma con plantillas en español según su tipo (`maintenance.ticket.assigned`, `…created_urgent`, `…closure_decided`, `maintenance.preventive.due_soon`, `…overdue`).
- **Despacho (arquitectura 6.5):** un ciclo cada 15 s toma los avisos pendientes (`FOR UPDATE SKIP LOCKED`), registra cada intento en `email_deliveries` y reintenta hasta 3 veces (espera de 1 y 5 min). Un timeout del proveedor deja el aviso `uncertain` y no se reintenta solo; el admin lo revisa y lo reenvía.
- **Proveedor de correo** (`src/notifications/mail-provider.ts`): `MAIL_PROVIDER=log` (por defecto, solo desarrollo y pruebas) registra el correo en el log y lo marca enviado; al iniciar, el servicio dice en su log qué proveedor usa. Si se pide un proveedor que no puede funcionar (`resend` sin `RESEND_API_KEY` o `MAIL_FROM`, o un nombre desconocido), el servicio no inicia en vez de pasar en silencio a `log`, y en producción `docker-compose.prod.yml` exige `MAIL_PROVIDER`. `MAIL_PROVIDER=resend` envía correo real con la API de [Resend](https://resend.com) desde `MAIL_FROM`, que debe usar el dominio verificado en Resend; el id del aviso va como `Idempotency-Key`, así un reintento tras un resultado incierto no duplica el correo. Un timeout o un 5xx de Resend deja el intento `uncertain`; un 4xx, `failed`. «Enviado» (`sent`) significa que Resend aceptó el correo, no que llegó al buzón: el rebote o el filtro de spam del destinatario no se ven aquí. La clave `RESEND_API_KEY` se guarda en SSM Parameter Store y nunca en el repo. Se usa Resend porque Amazon SES no está habilitado en el AWS Academy Learner Lab.
- **Envío y anulación:** al tomar un aviso para enviarlo, el despachador deja su intento de entrega «pendiente» en la misma transacción. Mientras ese intento esté en curso (hasta 5 min), anular o editar el aviso responde 409. Si una anulación se cuela en el instante del envío, el resultado no la pisa: el aviso queda anulado y el intento registra que el correo salió, porque un correo aceptado por el proveedor no se puede recuperar.

## Seguridad

Con `AUTH_MODE=demo` el servicio confía en los headers `X-Demo-Role` y `X-Demo-User` del ingreso de demostración. **No es seguro**: no se usa con datos reales. Con `AUTH_MODE=entra` valida el access token de Entra ID (`Authorization: Bearer`): firma con las claves del tenant, emisor (`ENTRA_TENANT_ID`), audiencia (`ENTRA_API_AUDIENCE`) y vencimiento; el rol sale del claim `roles` y el usuario de `oid`. Sin token válido responde 401.

## Requisitos

Node.js 24 o superior con **npm 11** (con npm 10 la instalación falla por las dependencias de Vite 8).

Entorno completo, documentos y decisiones del proyecto: repo `plataforma`. Reglas de código para agentes: `CLAUDE.md`.
