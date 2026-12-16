# Email Client Backend — System Architecture & Database Design

Complete technical documentation of the backend architecture, tech stack, security design, and PostgreSQL database schema.

---

## 1. Tech Stack

| Layer | Technology | Purpose |
| :--- | :--- | :--- |
| **Runtime & Language** | Node.js `>=20`, TypeScript `^5.7.3` (strict) | Type-safe backend runtime |
| **Web Framework** | Express `^4.21.2` | HTTP routing & middleware pipeline |
| **Database & Driver** | PostgreSQL + `pg` (`^8.13.1`) | Connection pooling (`Pool`, max 20) & parameterized raw SQL (no ORM) |
| **Validation** | Zod `^3.24.1` | Request (`body`, `params`, `query`) & fail-fast `env.ts` validation |
| **Authentication** | `jsonwebtoken` + `bcrypt` (cost 12) | 15m JWT access tokens, 7d rotating refresh tokens, password hashing |
| **Mail Protocols** | `imapflow` + `nodemailer` | IMAP & SMTP login verification (`verify()` only, no sending yet) |
| **HTML Sanitization** | `sanitize-html` | Strips `<script>`, `<iframe>`, `<form>`, `on*`, `javascript:` URLs |
| **Security Middleware** | `helmet`, `cors`, `express-rate-limit` | Security headers, credentialed CORS, endpoint rate limiting |
| **Logging** | `pino` + `pino-http` | Structured JSON logs with automatic secret redaction |
| **Testing & Quality** | Jest, `ts-jest`, `supertest`, ESLint, Prettier | Unit tests (10 suites, 98 tests), linting, formatting |

---

## 2. System Architecture (Modular Monolith)

The backend is structured as a **Modular Monolith** with strict separation of concerns and manual constructor Dependency Injection wired in [src/app.ts](file:///c:/Krishna/backend%20of%20email%20system/src/app.ts).

```mermaid
flowchart LR
  Client["Frontend / Postman"] --> Middleware["RequestId + Helmet + CORS + RateLimit + PinoHttp"]
  Middleware --> Routes["Routes (Zod Validate + Auth JWT)"]
  Routes --> Controller["Controller (HTTP req/res only)"]
  Controller --> Service["Service (Business Logic + Cross-Module Calls)"]
  Service --> Repository["Repository (Parameterized pg SQL only)"]
  Repository --> DB[("PostgreSQL")]
```

### Layering & Module Rules
1. **Strict Layering (`routes -> controller -> service -> repository`)**:
   - **Routes**: Attach auth middleware, rate limiters, and Zod validation.
   - **Controllers**: Extract `req.user`, `req.params`, `req.query`, `req.body` and return `sendSuccess(res, data, status)`. Zero business logic.
   - **Services**: Contain all business rules, encryption/decryption, and cross-module orchestration. Never touch `req`/`res` or SQL.
   - **Repositories**: Only layer that executes SQL queries against `pg.Pool`.
2. **Cross-Module Communication**:
   - Modules communicate **only through Services**, never through another module's repository:
     - `MailboxService` → `ProviderService.getConnectionConfig(slug, protocol)` & `ProviderService.resolveByEmail(email)`
     - `EmailService` → `MailboxService.assertOwnership(userId, mailboxId)`
3. **Shared Common Layer (`src/common/`)**:
   - `crypto/payload-crypto.ts` — Decrypts frontend CryptoJS (`PBKDF2` + `AES-256-CBC`) login payloads
   - `crypto/secret-crypto.ts` — Encrypts/decrypts mailbox app passwords (`AES-256-GCM` with AAD + key rotation)
   - `mail/imap-verify.ts` & `mail/smtp-verify.ts` — IMAP/SMTP credential verification with strict TLS
   - `sanitize/html-sanitizer.ts` — Email HTML sanitization with optional remote-image blocking
   - `validators/host.validator.ts` — SSRF protection (blocks private/loopback/metadata IPs & DNS rebinding)
   - `errors/` — `AppError`, `ErrorCode`, central `errorHandler`, `sendSuccess`
   - `middleware/` — `createAuthMiddleware`, `requireRoles`, `validate`, `asyncHandler`, `requestIdMiddleware`, rate limiters
   - `logger/logger.ts` — Pino logger with redacted paths (`password`, `appPassword`, `credential*`, `cipher`, `accessToken`, `refreshToken`, `otp`, `cookie`)
4. **Module Status**:
   - **Implemented**: `auth`, `provider`, `mailbox`, `email`
   - **Scaffolded (`.gitkeep` only, for upcoming phases)**: `sync`, `smtp`, `user`, `jobs`

---

## 3. Security Design

- **Login Payload Encryption**: Passwords are encrypted client-side with `PBKDF2` + `AES-256-CBC` before hitting `POST /auth/login/jwt`.
- **Session & Brute-Force Protection**:
  - Account lockout after 5 failed attempts (15m lock).
  - Refresh token rotation with family-wide revocation on token reuse.
  - IP-based device approval (`user_devices`) and optional login OTP (`001`, `002`, `003`, `403` `X-Custom-Info` codes).
- **Mailbox Credential Encryption (`AES-256-GCM`)**:
  - Each mailbox password is encrypted with a random 12-byte IV and **AAD = `mailbox.id`** (prevents cross-record ciphertext swapping).
  - Supports **key rotation** via `MAILBOX_KEYS` (JSON map of version → 32-byte base64 key) and `MAILBOX_KEY_CURRENT`.
  - Startup fails fast in [src/config/env.ts](file:///c:/Krishna/backend%20of%20email%20system/src/config/env.ts) if keys are missing or invalid.
- **No User-Supplied Mail Hosts**: IMAP/SMTP hosts and ports always come from `ProviderService`, never from user input.
- **Strict Ownership Isolation**: Every mailbox and email endpoint enforces `userId` ownership; unauthorized access returns `404` to prevent resource enumeration.
- **XSS Protection**: `GET /emails/:id` sanitizes `bodyHtml` server-side before returning to the client.

---

## 4. Database Design (PostgreSQL)

All enums, tables, and indexes are created idempotently at startup via `initializeDatabase()` in [src/config/db.ts](file:///c:/Krishna/backend%20of%20email%20system/src/config/db.ts).

### Entity-Relationship Diagram

```mermaid
erDiagram
  users ||--o{ refresh_tokens : "has"
  users ||--o{ user_devices : "has"
  users ||--o{ mailboxes : "owns"
  mailboxes ||--o{ emails : "stores"
  emails ||--o{ attachments : "has metadata"
```

### Custom PostgreSQL Enums

| Enum | Values |
| :--- | :--- |
| `registration_status` | `PENDING`, `LINK_VERIFIED`, `OTP_SENT`, `OTP_VERIFIED`, `COMPLETED` |
| `user_role` | `USER`, `ADMIN` |
| `provider_auth_type` | `APP_PASSWORD`, `OAUTH2` |
| `email_protocol` | `IMAP`, `POP3` |
| `security_protocol` | `SSL`, `TLS`, `STARTTLS`, `NONE` |
| `mailbox_status` | `PENDING`, `VERIFIED`, `FAILED`, `DISABLED` |

---

### Table Definitions & Indexes

#### 1. `registrations`
Tracks the multi-step registration workflow before a `users` row is created.
- **Columns**: `id` (UUID PK), `username`, `email`, `mobile`, `first_name`, `middle_name`, `last_name`, `status` (`registration_status`), `link_token_hash` (UNIQUE), `link_expires_at`, `otp_hash`, `otp_expires_at`, `otp_attempts`, `otp_sent_at`, `created_at`, `updated_at`
- **Indexes**: `idx_registrations_email (email)`, `idx_registrations_created_at (created_at)`

#### 2. `users`
Stores verified user accounts, credentials, lockout counters, and roles.
- **Columns**: `id` (UUID PK), `username` (UNIQUE), `email` (UNIQUE), `mobile` (UNIQUE), `first_name`, `middle_name`, `last_name`, `password_hash`, `roles` (`user_role[]`, default `['USER']`), `is_verified`, `require_otp`, `login_otp_hash`, `login_otp_expires_at`, `login_otp_attempts`, `failed_login_attempts`, `locked_until`, `expires_at`, `created_at`, `updated_at`
- **Indexes**: `idx_users_email (email)`, `idx_users_username (username)`

#### 3. `refresh_tokens`
Supports rotating refresh tokens and reuse detection via `family_id`.
- **Columns**: `id` (UUID PK), `user_id` (FK → `users.id` ON DELETE CASCADE), `token_hash` (UNIQUE), `family_id` (UUID), `expires_at`, `revoked_at`, `replaced_by_token_id`, `created_at`
- **Indexes**: `idx_refresh_tokens_user_id (user_id)`, `idx_refresh_tokens_family_id (family_id)`

#### 4. `user_devices`
Tracks approved client IP addresses per user.
- **Columns**: `id` (UUID PK), `user_id` (FK → `users.id` ON DELETE CASCADE), `ip_address`, `user_agent`, `is_approved`, `last_used_at`, `created_at`
- **Constraints & Indexes**: `UNIQUE (user_id, ip_address)`, `idx_user_devices_user_id (user_id)`

#### 5. `providers`
Stores email provider connection settings (currently seeded with `gmail`).
- **Columns**: `id` (UUID PK), `slug` (UNIQUE), `name`, `is_active`, `logo_url`, `help_url`, `auth_type` (`provider_auth_type`), `supported_protocols` (`email_protocol[]`), `imap_host`, `imap_port`, `imap_security`, `smtp_host`, `smtp_port`, `smtp_security`, `pop3_host`, `pop3_port`, `pop3_security`, `domains` (`TEXT[]`), `created_at`, `updated_at`
- **Indexes**: `idx_providers_slug (slug)`, `idx_providers_is_active (is_active)`, `idx_providers_domains` (GIN index on `domains`)

#### 6. `mailboxes`
Stores user-connected email accounts and AES-256-GCM encrypted credentials.
- **Columns**: `id` (UUID PK), `user_id` (FK → `users.id` ON DELETE CASCADE), `provider_slug`, `email_address`, `display_name`, `label`, `incoming_protocol` (`email_protocol`), `auth_type` (`provider_auth_type`), `credential_cipher`, `credential_iv`, `credential_tag`, `key_version`, `status` (`mailbox_status`), `last_sync_at`, `last_error`, `created_at`, `updated_at`
- **Constraints & Indexes**: `UNIQUE (user_id, email_address)`, `idx_mailboxes_user_id (user_id)`

#### 7. `emails`
Stores synced/seeded emails per mailbox and folder with soft-delete support and idempotent upsert key.
- **Columns**: `id` (UUID PK), `mailbox_id` (FK → `mailboxes.id` ON DELETE CASCADE), `folder` (default `'INBOX'`), `uid` (INTEGER), `message_id`, `from_name`, `from_address`, `to_addresses` (JSONB), `cc_addresses` (JSONB), `subject`, `snippet`, `body_text`, `body_html`, `date` (TIMESTAMPTZ), `is_read`, `is_starred`, `has_attachments`, `is_deleted` (soft delete), `created_at`
- **Constraints & Indexes**:
  - `UNIQUE (mailbox_id, folder, uid)` — ensures idempotent email saves without duplicates
  - `idx_emails_mailbox_folder_date (mailbox_id, folder, date DESC, id DESC)` — powers fast cursor pagination
  - `idx_emails_message_id (message_id)`

#### 8. `attachments`
Stores attachment **metadata only** (no binary file bytes in PostgreSQL).
- **Columns**: `id` (UUID PK), `email_id` (FK → `emails.id` ON DELETE CASCADE), `filename`, `mime_type`, `size`, `part_id`, `content_id`
- **Indexes**: `idx_attachments_email_id (email_id)`
