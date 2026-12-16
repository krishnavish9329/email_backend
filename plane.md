src/
├─ modules/
│  ├─ auth/        (register, login, refresh, verify)
│  ├─ provider/    (Gmail/Outlook/custom: host, port, protocol)
│  ├─ mailbox/     (user's connected accounts, encrypted creds)
│  ├─ email/       (list, read, search, stored messages)
│  ├─ smtp/        (send mail)
│  └─ sync/        (IMAP/POP3 worker, BullMQ + Redis)
├─ common/         (crypto, middleware, errors, config)
├─ app.ts
└─ server.ts
Each module has its own routes → controller → service → repository. Modules should call each other only through services.






# ROLE
You are a senior backend architect and engineer. Build a production-grade, modular-monolith backend for a "Web Email Client" system using Node.js, TypeScript and Express. Write clean, typed, tested, maintainable code. Do not use placeholder or pseudo code. Every file must be complete and runnable.

# PROJECT SUMMARY
Users register on a landing page, log in, connect their own email accounts (Gmail, Outlook, custom provider), verify them, and then use a dashboard to send mail via SMTP and receive mail via IMAP or POP3 depending on the provider/protocol selected. The frontend (Next.js) lives in a SEPARATE repository. This repo is the BACKEND ONLY.

# TECH STACK (fixed)
- Node.js 20+, TypeScript (strict mode, no `any`), Express
- PostgreSQL + Prisma ORM
- Redis + BullMQ (background jobs and sync workers)
- Zod (validation), bcrypt or argon2 (password hashing), jsonwebtoken (JWT)
- nodemailer (SMTP), imapflow (IMAP), a maintained POP3 client (e.g. node-pop3 or poplib wrapper), mailparser (parse messages)
- pino (logging), helmet, cors, express-rate-limit, dotenv + zod-validated env config
- Jest + ts-jest + supertest (tests), ESLint + Prettier, Husky + lint-staged
- Docker + docker-compose (api, worker, postgres, redis, mailpit for local mail testing)
- Swagger/OpenAPI docs (swagger-ui-express)

# ARCHITECTURE
Modular monolith with clean layering. Each module has: routes -> controller -> service -> repository. Controllers contain no business logic. Services contain no Express objects (no req/res). Repositories are the only layer touching Prisma. Modules talk to each other only through service interfaces, never through another module's repository.

Folder structure:

src/
  config/            env.ts (zod-validated), constants.ts
  common/
    crypto/          payload-crypto.ts (login payload), secret-crypto.ts (AES-256-GCM for mailbox passwords)
    errors/          AppError, error codes, error-handler middleware
    middleware/      auth.middleware, validate.middleware, rate-limit, request-id, async-handler
    logger/          pino setup with redaction
    mailer/          system mailer (for OTP and verification emails only)
    utils/           token.ts (sha256, random token, OTP)
    types/
  modules/
    auth/            registration, login, refresh, logout, me
    user/
    provider/        provider presets and protocol config
    mailbox/         user's connected email accounts + verify
    email/           stored messages: list, read, search, mark read, delete
    smtp/            send email
    sync/            IMAP/POP3 sync workers and queues
  jobs/              BullMQ queues, processors, cron (cleanup)
  app.ts             express app (no listen)
  server.ts          http server bootstrap and graceful shutdown
  worker.ts          separate entry point for BullMQ workers
prisma/              schema.prisma, migrations, seed.ts
tests/               unit/ and integration/
docker/, docker-compose.yml, .env.example, README.md

# MODULE 1: AUTH, REGISTRATION (multi-step, no User row until the end)
Use a separate `Registration` table. Create the real `User` only in the final step.

Step 1  POST /auth/register/start
  Input: username, email, mobile (validate: username 3-30 chars [a-zA-Z0-9_.], valid email, Indian mobile /^[6-9]\d{9}$/).
  Action: save Registration (status PENDING), generate a random 32-byte token, store ONLY its SHA-256 hash, link TTL 30 minutes, email a "Create your account" link: {FRONTEND_URL}/register/complete?token=...
  Anti-enumeration: return the same generic response whether or not the email/username/mobile already exists.

Step 2  POST /auth/register/verify-link  { token }
  Validate token (exists, not expired, not completed) -> status LINK_VERIFIED. Return email, username, mobile for prefilling.

Step 3  POST /auth/register/profile  { token, firstName, middleName?, lastName, email }
  Email must match the Step 1 email (case-insensitive). Save names. Generate a 6-digit OTP using crypto.randomInt, store only its SHA-256 hash, TTL 10 minutes, resend cooldown 60 seconds, then email the OTP. Status -> OTP_SENT.

Step 4  POST /auth/register/verify-otp  { token, otp }
  Max 5 attempts (counter in DB), reject expired OTP, clear the OTP hash on success. Status -> OTP_VERIFIED.

Step 5  POST /auth/register/set-password  { token, password, confirmPassword }
  Password policy: min 8 chars, 1 uppercase, 1 number, 1 special char. Hash with bcrypt (cost 12) or argon2. Create User and mark Registration COMPLETED in ONE database transaction.

Also add: POST /auth/register/resend-link and a cron job that deletes incomplete registrations older than 24 hours.
Never log or return tokens or OTPs in any response, even in development (use Mailpit for local testing).

# MODULE 1B: AUTH, LOGIN WITH ENCRYPTED PAYLOAD
Endpoint: POST /auth/login/jwt  (also alias POST /login/jwt)
The frontend encrypts {username, password, ipAddress} and sends it as `loginRequest`.
Accept it in the JSON BODY ({ "loginRequest": "..." }). Credentials must NOT be accepted in the query string by default; add a config flag LEGACY_QUERY_LOGIN=false that enables query support only for backward compatibility with old clients.

Encryption spec (must be byte-compatible with the CryptoJS frontend code):
- Passphrase from env LOGIN_PASSPHRASE (default for dev only: login_key_smpp_key)
- Salt: random 16 bytes; IV: random 16 bytes
- Key: PBKDF2(passphrase, salt, 1000 iterations, 32 bytes key length, SHA1)
- Cipher: AES-256-CBC with PKCS7 padding
- Output format: salt_hex (32 chars) + iv_hex (32 chars) + base64_ciphertext
- Payload JSON: { username, password, ipAddress }
Implement decryptLoginPayload() and an encryptLoginPayload() helper (used by tests), plus a test that proves round-trip compatibility. Include a sample CryptoJS snippet in the README for the frontend team.

Login logic and response header X-Custom-Info:
  "001" -> device access required (unknown device/IP for this user; implement a UserDevice table and a device-approval flow)
  "002" or "003" -> OTP required (2FA/unverified; implement OTP for login via email)
  "403" -> account expired
  empty -> login successful
Success response: { id, accessToken, username, roles } and refresh token in an httpOnly, secure, sameSite cookie.
Use short-lived access token (15 min) and rotating refresh tokens (stored hashed in DB, revoked on logout and on reuse detection).
CORS must expose the X-Custom-Info header.
Rate-limit login (per IP and per username) and add account lockout after repeated failures. Use constant-time comparisons and identical error messages for wrong username vs wrong password.
Add RBAC (roles: user, admin) via middleware.
Other endpoints: POST /auth/refresh, POST /auth/logout, GET /auth/me, POST /auth/forgot-password, POST /auth/reset-password.

# MODULE 2: PROVIDER
Provider table with presets: Gmail, Outlook/Office365, Yahoo, Zoho, and Custom.
Fields: name, smtpHost, smtpPort, smtpSecure, imapHost, imapPort, imapSecure, pop3Host, pop3Port, pop3Secure, supportsOAuth, authType (PASSWORD | APP_PASSWORD | OAUTH2).
Seed these presets (Gmail: smtp.gmail.com:465, imap.gmail.com:993, pop.gmail.com:995, etc.). GET /providers lists them.

# MODULE 3: MAILBOX (user's connected accounts)
Mailbox fields: userId, providerId, emailAddress, incomingProtocol (IMAP | POP3), smtp/imap/pop3 overrides for Custom provider, encrypted credentials, status (PENDING | VERIFIED | FAILED | DISABLED), lastSyncAt, lastError.
Endpoints: POST /mailboxes (create), POST /mailboxes/:id/verify, GET /mailboxes, PATCH /mailboxes/:id, DELETE /mailboxes/:id.
Verify flow: perform a real SMTP verify (nodemailer transporter.verify) AND a real login to IMAP or POP3 based on the selected protocol, with timeouts. On success set status VERIFIED and enqueue the first sync job. On failure return a clear, safe error.
Credentials (app password / OAuth tokens) are encrypted at rest with AES-256-GCM (random IV per record, auth tag stored, key from env MAILBOX_ENCRYPTION_KEY, key-version field for rotation). Never log or return them. Design the credential layer so OAuth2 (XOAUTH2) for Gmail/Outlook can be added later without schema changes.
Enforce ownership: a user can only access their own mailboxes.
Protect against SSRF for Custom provider hosts (block private/loopback IP ranges and metadata IPs).

# MODULE 4: SMTP SENDING
POST /mailboxes/:id/send  { to[], cc[], bcc[], subject, text, html, attachments[] }
Use nodemailer with that mailbox's decrypted credentials; pool connections safely. Validate recipients, limit attachment size and count, sanitize HTML. Queue sends through BullMQ with retries and exponential backoff; store sent messages in a Sent folder record with status (QUEUED | SENT | FAILED). Per-user sending rate limit.

# MODULE 5: SYNC WORKER (runs as a separate process: src/worker.ts)
- BullMQ queues: mailbox-sync, send-mail, cleanup.
- IMAP: use imapflow; incremental sync using UID and UIDVALIDITY per folder (INBOX, Sent, etc.); handle UIDVALIDITY changes; fetch headers + body structure, parse with mailparser; store messageId, from, to, subject, date, snippet, body (text/html), flags, attachments metadata. Optional IMAP IDLE for near-real-time.
- POP3: fetch using UIDL to avoid duplicates, optionally delete from server based on a mailbox setting.
- Deduplicate by (mailboxId, messageId/uid). Idempotent jobs. Retry with backoff; on repeated auth failure mark mailbox FAILED and notify user.
- Scheduled periodic sync per mailbox (repeatable jobs) plus manual POST /mailboxes/:id/sync.
- Graceful shutdown: close IMAP connections and drain queues.
- Concurrency limit and per-mailbox lock so the same mailbox is never synced twice at once.

# MODULE 6: EMAIL API
GET /mailboxes/:id/emails (cursor pagination, folder filter, search, unread filter), GET /emails/:id, PATCH /emails/:id (read/unread, star), DELETE /emails/:id, GET /emails/:id/attachments/:attId. Sanitize HTML before returning it to the client.

# CROSS-CUTTING REQUIREMENTS
- Unified API response shape: { success, data, error: { code, message, details } }. Central error handler with typed AppError classes and stable error codes.
- Request validation with Zod on every endpoint; request-id middleware; structured pino logs with redaction of password, token, otp, authorization, cookie, credentials fields.
- Env validation at startup (fail fast). No secrets in code. Provide .env.example with every variable documented.
- Security: helmet, strict CORS from FRONTEND_URL, HTTPS-only cookies in production, body size limits, no stack traces in production responses, dependency audit script.
- Health endpoints: GET /health (liveness) and GET /ready (checks DB and Redis).
- Graceful shutdown for API and worker (SIGTERM/SIGINT).
- Database: Prisma migrations, proper indexes (email, username, mobile, mailboxId+uid, createdAt), unique constraints, transactions where multiple writes must succeed together.
- Dockerfile (multi-stage, non-root user) and docker-compose for api, worker, postgres, redis, mailpit.
- OpenAPI/Swagger docs generated or hand-written for all endpoints.
- Clean code rules: SOLID, small functions, dependency injection via constructors (or a light container) so services are unit-testable, no circular dependencies, no magic strings (use enums and constants), meaningful names, JSDoc on public service methods.

# TESTING
- Unit tests: crypto (round trip, wrong key, tampered data), token/OTP helpers, every registration step including expiry, wrong OTP, max attempts, cooldown, email mismatch, and the login branches 001/002/003/403/success.
- Integration tests with supertest against a test database (use testcontainers or a docker test DB): full registration flow end to end, login flow, mailbox verify (mock SMTP/IMAP with a test server such as smtp-server and a mocked imapflow), sync dedupe.
- Target at least 80% coverage on services. Add npm scripts: dev, build, start, worker, test, test:cov, lint, format, prisma:migrate, prisma:seed.

# EXECUTION PLAN (stop after each phase and wait for my approval)
Phase 0: Show the final folder structure, Prisma schema, and API endpoint list. Wait for approval.
Phase 1: Project scaffolding, config, logger, error handling, Docker, Prisma schema + migrations.
Phase 2: Registration flow (5 steps) + system mailer + tests.
Phase 3: Encrypted login, JWT/refresh, devices, OTP, RBAC + tests.
Phase 4: Provider + Mailbox (encryption, verify) + tests.
Phase 5: SMTP send queue + tests.
Phase 6: Sync worker (IMAP and POP3) + email APIs + tests.
Phase 7: Swagger docs, README (setup, architecture diagram in Mermaid, frontend integration guide with CryptoJS sample), final security review checklist.

# DEFINITION OF DONE
`docker compose up` starts everything; `npm test` passes; `npm run lint` is clean; no `any`; no secrets or credentials in logs; README explains how to run, test and integrate the frontend.

Start with Phase 0 now.