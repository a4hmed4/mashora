# مشوري — Mashora Django API

Django 5 / DRF / PostgreSQL 16 backend for the Arabic legal consultation client. The API is rooted at `/api/v1`; JSON field names are camelCase and errors follow `{ "error": { "code": "...", "message": "رسالة عربية", "details": {} } }`. Dates are ISO-8601 UTC.

## Local run

Install Python 3.11 and Docker, copy `.env.example` to `.env`, then run:

```sh
docker compose up --build
docker compose exec web python manage.py migrate
docker compose exec web python manage.py seed_demo
```

The `.env` service URLs use `localhost` for Django commands run from Windows. Compose overrides them with `postgres`, `redis`, and `object-storage` inside containers. If running migrations in Docker, use `docker compose exec web python manage.py migrate`.

Daphne listens on port 8000, PostgreSQL on host port 5433 (container port 5432), Redis on 6379, and the RustFS console on 9001. RustFS exposes the S3 API on port 9000. Swagger UI is at `/api/v1/docs`, and the `mashoraapi` OpenAPI schema is served at `/api/v1/mashoraapi.yaml` (the previous `/api/v1/openapi.yaml` URL remains available) or generated as `mashoraapi.yaml` with `make schema`. For a physical phone on Wi-Fi, set `S3_PUBLIC_ENDPOINT_URL` to the computer's LAN address. OTPs are written to the development process console. Do not use the example credentials outside local development.

The old `minio/minio` Docker Hub image is no longer pullable, so Compose uses the official RustFS S3-compatible image for local object storage. Existing `miniodata` volumes are left untouched; local RustFS data is stored in the separate `objectdata` volume.

## Lawyer ratings and payouts

Lawyers can edit their biography and services, set a verified profile image, and view their consultations and rating summary in the mobile profile. Client ratings appear in the consultation chat and on the lawyer profile. A law office's displayed rating is calculated from the ratings of its lawyers.

Paid consultations create earnings awaiting superuser approval. The temporary split is 20% to the platform, 30% to an approved law office, and 50% to its assigned lawyer. Freelance lawyers receive the remaining 80% after the platform's 20% share. `PLATFORM_COMMISSION_PERCENT` and `OFFICE_EARNING_PERCENT` configure the first two percentages. The office owner and lawyer can submit separate bank or wallet withdrawal requests from their account pages. The superuser approves earnings and withdrawal requests in Django Admin, then records transfers as paid. The payout is currently recorded manually; no bank or wallet transfer provider is connected. Default withdrawal limits are `MIN_WITHDRAWAL_AMOUNT=100` and `MAX_WITHDRAWAL_AMOUNT=50000` EGP.

## Full flow

```sh
API=http://localhost:8000/api/v1
# Request/verify OTP; use the code shown in local server console.
curl -X POST "$API/auth/otp/request" -H 'Content-Type: application/json' -d '{"identity":"01100000001"}'
curl -X POST "$API/auth/otp/verify" -H 'Content-Type: application/json' -d '{"identity":"01100000001","code":"123456"}'
# Use accessToken from response as CLIENT_TOKEN.
curl -X POST "$API/consultations" -H "Authorization: Bearer $CLIENT_TOKEN" -H 'Content-Type: application/json' -d '{"specialty":"CIVIL","title":"مراجعة عقد إيجار","description":"أحتاج إلى مراجعة عقد الإيجار."}'
# Sign in as seeded lawyer 01000000001 and accept the returned consultation UUID.
curl -X POST "$API/lawyer/consultations/$ID/accept" -H "Authorization: Bearer $LAWYER_TOKEN" -H 'Content-Type: application/json' -d '{"price":1200}'
curl -X POST "$API/consultations/$ID/payments" -H "Authorization: Bearer $CLIENT_TOKEN" -H 'Content-Type: application/json' -d '{"method":"CARD"}'
# Call the returned mock checkout URL to activate the consultation.
curl -X POST "$API/consultations/$ID/messages" -H "Authorization: Bearer $CLIENT_TOKEN" -H 'Content-Type: application/json' -d '{"text":"شكراً، أرسلت تفاصيل القضية."}'
curl -X POST "$API/consultations/$ID/complete" -H "Authorization: Bearer $LAWYER_TOKEN"
curl -X POST "$API/consultations/$ID/rating" -H "Authorization: Bearer $CLIENT_TOKEN" -H 'Content-Type: application/json' -d '{"stars":5,"comment":"تجربة ممتازة"}'
```

## Design and operations

- `AUTH_USER_MODEL=accounts.User` is configured before the checked-in initial migrations. PostgreSQL is required for the ArrayField specialties and sequential consultation-number sequence.
- Consultation writes go through `consultations.services`; accept locks the row in a transaction. Payment callbacks lock the payment and consultation and are idempotent. Refunds are ADMIN-only; lawyer and consultation management is ADMIN/MANAGER.
- Redis stores OTP digests for five minutes and counters; set `OTP_PROVIDER=multi` with SMTP and SMS adapter credentials for production. Refresh credentials are opaque, hashed, rotate on use, and token reuse revokes their family.
- Sensitive descriptions and messages use AES-GCM at rest. Set and securely manage the 32-byte encryption key and key ID; rotate with a migration process before removing old keys.
- Files use private S3-compatible presigned URLs. Upload confirmation checks actual magic bytes, file size, and voice-note duration before making a file downloadable.
- `PAYMENT_PROVIDER=mock` is development-only. Paymob checkout and refunds require API/HMAC/integration credentials; webhook HMAC verification uses Paymob's ordered field sequence.
- Background deadline processing is scheduled each minute by Celery Beat. For production set `DJANGO_SETTINGS_MODULE=config.settings.prod`, strong secrets, HTTPS proxy configuration, allowed origins, Sentry DSN, and real SMS/email/Expo adapters.

## Quality

Run `pytest`, `ruff check .`, `mypy .`, and `python manage.py check --deploy` in the Python 3.11 environment. PostgreSQL transaction race and Channels tests should run against the Docker services.
