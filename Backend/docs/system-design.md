# Mashora backend system design

## Runtime topology

```mermaid
flowchart LR
  Mobile[Expo mobile app] -->|HTTPS REST + JWT| Daphne[Daphne / Django ASGI]
  Mobile <-->|WebSocket + first-frame JWT auth| Daphne
  Daphne --> Postgres[(PostgreSQL 16)]
  Daphne --> Redis[(Redis)]
  Daphne --> S3[(Private S3 / RustFS locally)]
  Daphne --> Paymob[Paymob]
  Daphne --> CeleryQueue[Redis task queue]
  CeleryQueue --> Worker[Celery worker]
  Beat[Celery Beat] --> CeleryQueue
  Worker --> Expo[Expo Push API]
  Worker --> Postgres
```

## Application boundaries

- `accounts` owns the custom UUID user, role, OTP login, opaque refresh-token families, and profile endpoints.
- `lawyers` owns lawyer credentials, specialties, activation, and lawyer-feed eligibility.
- `consultations` owns the consultation aggregate, ratings, sequential public number, state transitions, and deadline jobs.
- `chat` owns REST message writes, read pagination, and the read-only WebSocket event consumer. REST is the only message-write path.
- `uploads` owns presign, upload confirmation, MIME/size/duration checks, authorized download links, and download audits.
- `payments` owns payment providers, the payment state, signed callbacks, idempotency, refunds, and late-payment refunds.
- `notifications` owns inbox records, Expo device tokens, and retryable push delivery.
- `adminapi` exposes role-guarded management and reporting endpoints. `core` provides shared encryption, permissions, pagination, JSON casing, and error handling.

HTTP views validate transport input with serializers and delegate stateful work to domain services. Models enforce durable invariants with foreign keys, check constraints, uniqueness, and indexes. PostgreSQL is required because specialties use `ArrayField`, acceptance uses row locking, and public numbers use a dedicated sequence.

## Consultation and payment flow

1. An OTP verified identity resolves to its existing fixed-role user or creates a CLIENT. Access JWTs last 15 minutes; opaque refresh tokens are SHA-256 hashed, rotate under a row lock, and reuse revokes their family.
2. The client creates an AVAILABLE consultation. Matching active lawyers receive inbox and push notifications.
3. A lawyer acceptance locks the consultation row. Only one request can claim AVAILABLE; the winner transitions through LOCKED to AWAITING_PAYMENT and records the quote and deadline.
4. A client can create one pending payment at a time. A verified Paymob HMAC callback checks amount and currency, locks payment and consultation, then activates the consultation. Duplicate callbacks do not repeat the transition. A late successful charge is recorded and queued for refund.
5. Celery Beat checks deadlines every minute, sends a deduplicated two-hour warning, and expires unpaid consultations. Each state transition is audited and broadcast after commit.
6. ACTIVE consultations allow REST message writes and WebSocket events. COMPLETED consultations remain readable but cannot be changed. Ratings are unique per consultation and update the lawyer's aggregate profile values.

## File and confidentiality boundary

The object bucket is private. Uploads use short-lived presigned PUT URLs, then an authenticated confirmation reads the actual object bytes and rejects mismatched MIME, size, or voice duration. Downloads are issued only after participant/staff authorization, expire quickly, and create an audit record. Consultation descriptions and message text use AES-256-GCM with a key ID; retain old key IDs during rotation until stored data is re-encrypted.

API errors share the Arabic `{error:{code,message,details}}` envelope. JSON parsers accept camelCase and renderers return camelCase. Access tokens are sent in REST Authorization headers; WebSockets require an `auth` frame within five seconds and never accept JWTs in query parameters.

## Deployment configuration

Docker Compose runs Daphne, Celery worker/beat, PostgreSQL, Redis, and RustFS as the local S3-compatible store. Secrets are read from the untracked `.env` file at runtime; `.dockerignore` prevents it from entering the image. Production must use `config.settings.prod`, PostgreSQL, Redis, HTTPS, explicit hosts/origins, a 32-byte encryption key ring, OTP email/SMS adapters, Paymob credentials, S3 credentials, and an Expo access token where required.
