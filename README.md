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

- Esqueleto desplegable: health checks, conexión a la base y esquema inicial (`notifications`).
- Endpoints de negocio y despacho de correo: pendientes según el plan de trabajo.

## Seguridad

Con `AUTH_MODE=demo` el servicio confía en los headers `X-Demo-Role` y `X-Demo-User` del ingreso de demostración. **No es seguro**: no se usa con datos reales. Con `AUTH_MODE=entra` valida el access token de Entra ID (`Authorization: Bearer`): firma con las claves del tenant, emisor (`ENTRA_TENANT_ID`), audiencia (`ENTRA_API_AUDIENCE`) y vencimiento; el rol sale del claim `roles` y el usuario de `oid`. Sin token válido responde 401.

## Requisitos

Node.js 24 o superior con **npm 11** (con npm 10 la instalación falla por las dependencias de Vite 8).

Entorno completo, documentos y decisiones del proyecto: repo `plataforma`. Reglas de código para agentes: `CLAUDE.md`.
