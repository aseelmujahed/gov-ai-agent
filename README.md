# Voice + NLP Backend (Node.js + TypeScript)

This is a **working backend skeleton** that includes:
- REST APIs for **Mobile App** (services, OTP, appointments)
- REST APIs for **Admin Dashboard** (login, CRUD services, analytics, audit logs)
- WebSocket gateway for **Voice sessions** (`/voice`) with a working text-based MVP flow
- PostgreSQL + Prisma schema for the project tables
- Jest unit tests (semantic utilities)

> ⚠️ Embeddings are currently a **deterministic stub** so you can build end-to-end quickly.
> Replace it later with real embeddings (Azure OpenAI / OpenAI) without changing the DB/API contracts.

## 1) Quick Start

### Prerequisites
- Node.js 18+
- Docker (for PostgreSQL)

### Setup
```bash
cd backend
cp .env.example .env
npm install

docker compose up -d
npm run prisma:generate
npm run prisma:migrate
npm run seed

npm run dev
```

Server: `http://localhost:4000`

Health:
```bash
curl http://localhost:4000/health
```

## 2) REST APIs

### Services
- `GET /services`
- `GET /services/:id`
- `GET /services/semantic-search?q=...`

Dev helper:
- `POST /services/_dev/create`

### OTP
- `POST /auth/otp/request` `{ nationalId, phone }`
- `POST /auth/otp/verify` `{ phone, otp }` → returns JWT token

### Appointments (requires JWT)
- `POST /appointments` `{ serviceId, date }`
- `GET /appointments/me`
- `PATCH /appointments/:id`
- `PATCH /appointments/:id/cancel`

### Admin
Seed creates:
- email: `admin@example.com`
- password: `admin1234`

Admin endpoints:
- `POST /admin/auth/login`
- `POST /admin/services`
- `PUT /admin/services/:id`
- `DELETE /admin/services/:id` (soft delete -> `isActive=false`)
- `GET /admin/analytics/summary`
- `GET /admin/audit-logs`

## 3) Voice WebSocket (MVP)

Connect to:
- WS path: `ws://localhost:4000/voice`

Protocol (JSON messages):
- Send `{ "type": "START_CALL" }` → receive `{ "type": "CALL_STARTED", "sessionId": "..." }`
- Send `{ "type": "FINAL_TRANSCRIPT", "sessionId": "...", "text": "بدي احجز جواز سفر" }`
- Receive `{ "type": "BOT_TEXT", "sessionId": "...", "text": "..." , "meta": {...} }`

> AUDIO streaming is stubbed (`AUDIO_CHUNK`) — integrate Azure STT streaming later.

## 4) Testing
```bash
npm test
```

## 5) Next TODOs (High priority)
1. Replace embedding stub with a real embedding model
2. Implement Azure STT streaming in `/voice` for `AUDIO_CHUNK`
3. Implement TTS and return `BOT_AUDIO` chunks
4. Implement OTP flow inside voice dialogue state machine
5. Add robust integration tests with a Postgres test DB
