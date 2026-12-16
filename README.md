# Email Client Backend

Modular-monolith backend foundation built with **Node.js 20**, **TypeScript (strict)**, **Express**, and **PostgreSQL (`pg`)**.

## Implemented Scope
1. **Multi-step Registration Flow** (`/auth/register/*`)
   - `POST /auth/register/start` — Anti-enumeration start, generates 32-byte link token (SHA-256 hashed in DB, 30m TTL) and emails verification link.
   - `POST /auth/register/resend-link` — Resends verification link if an incomplete registration exists.
   - `POST /auth/register/verify-link` — Validates link token and returns prefill data (`email`, `username`, `mobile`).
   - `POST /auth/register/profile` — Validates email match, saves profile names, generates 6-digit OTP (SHA-256 hashed, 10m TTL, 60s resend cooldown) and emails it.
   - `POST /auth/register/verify-otp` — Verifies 6-digit OTP (max 5 attempts) and clears OTP hash.
   - `POST /auth/register/set-password` — Enforces password policy, hashes with `bcrypt` (cost 12), creates `User` and marks `Registration` `COMPLETED` in one transaction.
2. **Encrypted Login & Session Flow**
   - `POST /auth/login/jwt` (and alias `POST /login/jwt`) — Decrypts `loginRequest` (`{ username, password, ipAddress }`), enforces lockout, account expiry (`X-Custom-Info: 403`), device approval (`X-Custom-Info: 001`), and OTP challenges (`X-Custom-Info: 002` / `003`). Issues 15m JWT access token and rotating httpOnly refresh token cookie.
   - `POST /auth/refresh` — Rotates refresh tokens with reuse detection (revokes token family on reuse).
   - `POST /auth/logout` — Revokes refresh token and clears cookie.
   - `GET /auth/me` — Returns authenticated user info.
   - `POST /auth/devices/approve` — Admin endpoint (`Role.ADMIN`) to approve a user device IP.
3. **Providers** (`/providers`)
   - `GET /providers`, `GET /providers/resolve?email=...`, `GET /providers/:slug`, `POST /providers`, `PATCH /providers/:id`, `DELETE /providers/:id`.
4. **Mailbox** (`/mailboxes`, JWT-protected)
   - `POST /mailboxes` — Connect a Gmail mailbox (`IMAP` + `APP_PASSWORD` only for now), validate email domain against provider, encrypt app password with AES-256-GCM (AAD = mailbox ID), enforce `MAX_MAILBOXES_PER_USER`.
   - `POST /mailboxes/:id/verify` — Rate-limited endpoint; verifies IMAP (`imapflow`) and SMTP (`nodemailer` `verify()`) login using `ProviderService.getConnectionConfig`.
   - `GET /mailboxes` — List user's mailboxes (safe fields only).
   - `PATCH /mailboxes/:id` — Update `displayName`, `label`, or replace `appPassword` (resets status to `PENDING`).
   - `DELETE /mailboxes/:id` — Delete mailbox and cascade stored emails/attachments.
5. **Email / Inbox API** (`/mailboxes/:id/emails`, `/emails/:id`, JWT-protected)
   - `GET /mailboxes/:id/emails` — Cursor-paginated list (`limit`, `cursor`, `folder`, `unread`, `q` search), excluding full bodies and soft-deleted emails.
   - `GET /emails/:id` — Full email with `sanitize-html` applied to `bodyHtml` (supports `blockRemoteImages=true`) and attachment metadata.
   - `PATCH /emails/:id` — Update `isRead` / `isStarred`.
   - `DELETE /emails/:id` — Soft-delete email locally.

Remaining module directories (`user`, `smtp`, `sync`, `jobs`) are scaffolded with `.gitkeep` for future implementation.

## Quick Start

### 1. Local Development
```bash
cp .env.example .env
npm install
npm run dev
```
- API: `http://localhost:4000`
- Health: `GET /health`, Readiness: `GET /ready`
- Tables and default providers are automatically created/seeded on server startup via `initializeDatabase()` in `src/config/db.ts`.

## Scripts
- `npm run dev` — Start dev server with hot reload
- `npm run build` — Compile TypeScript to `dist/`
- `npm start` — Run compiled production server
- `npm test` — Run Jest unit tests
- `npm run test:cov` — Run tests with coverage
- `npm run lint` — Run ESLint
- `npm run format` — Format code with Prettier
- `npm run seed:emails -- --mailbox <mailbox-uuid>` — Dev-only script to seed 50 sample emails (refuses to run when `NODE_ENV=production`)

## Mailbox & Email Environment Variables
Add these to `.env` (see `.env.example`):
- `MAILBOX_KEYS` — JSON map of key version to base64-encoded 32-byte AES-256 key (e.g. `{"v1":"..."}`)
- `MAILBOX_KEY_CURRENT` — Active key version in `MAILBOX_KEYS` used for new encryptions (e.g. `v1`)
- `MAX_MAILBOXES_PER_USER` — Max connected mailboxes per user (default `5`)
- `IMAP_TIMEOUT_MS` — IMAP connection/auth timeout in ms (default `15000`)
- `SMTP_VERIFY_TIMEOUT_MS` — SMTP verify timeout in ms (default `15000`)

## Frontend CryptoJS Integration Example
The backend expects `loginRequest` in the JSON body encrypted identically to:

```javascript
import CryptoJS from 'crypto-js';

export function encryptLoginPayload(payload, passphrase) {
  const salt = CryptoJS.lib.WordArray.random(16);
  const iv = CryptoJS.lib.WordArray.random(16);
  const key = CryptoJS.PBKDF2(passphrase, salt, {
    keySize: 256 / 32,
    iterations: 1000,
    hasher: CryptoJS.algo.SHA1,
  });

  const encrypted = CryptoJS.AES.encrypt(JSON.stringify(payload), key, {
    iv,
    padding: CryptoJS.pad.Pkcs7,
    mode: CryptoJS.mode.CBC,
  });

  return (
    salt.toString(CryptoJS.enc.Hex) +
    iv.toString(CryptoJS.enc.Hex) +
    encrypted.ciphertext.toString(CryptoJS.enc.Base64)
  );
}
```






{
    "success": true,
    "data": {
        "id": "8603753a-d489-4894-9de2-c8c7a1a35a05",
        "username": "Krishna",
        "email": "krishna.toss.it@gmail.com"
    },
    "error": null
}


Hti@2026



{
    "success": true,
    "data": {
        "id": "3439a8ef-513b-4c7d-ac19-f1d71f802349",
        "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIzNDM5YThlZi01MTNiLTRjN2QtYWMxOS1mMWQ3MWY4MDIzNDkiLCJ1c2VybmFtZSI6IktyaXNobmEiLCJyb2xlcyI6WyJVU0VSIiwiQURNSU4iXSwidHlwZSI6ImFjY2VzcyIsImlhdCI6MTc5NzM1MTQzOCwiZXhwIjoxNzk3MzUyMzM4fQ.1UlKdLT2WiVLZ4tcD4yD66R2nYGPOs7KVFfMOkslc-s",
        "username": "Krishna",
        "roles": [
            "USER",
            "ADMIN"
        ]
    },
    "error": null
}




// {
//   "slug": "gmail",
//   "name": "Krishna",
//   "isActive": true,
//   "authType": "nkqafiauebaszokn",
//   "supportedProtocols": ["IMAP"],
//   "imapHost": "smtp.gmail.com",
//   "imapPort": 465,
//   "imapSecurity": "SSL",
//   "smtpHost": "smtp.gmail.com",
//   "smtpPort": 587,
//   "smtpSecurity": "STARTTLS",
//   "domains": ["gmail.com"]
// }


{
    "success": true,
    "data": {
        "id": "7bc9bb85-a7ab-46f0-a868-5c563b1c995b",
        "slug": "gmail-custom",
        "name": "Krishna",
        "logoUrl": null,
        "helpUrl": null,
        "authType": "APP_PASSWORD",
        "supportedProtocols": [
            "IMAP"
        ],
        "requiredInputs": [
            "emailAddress",
            "appPassword"
        ]
    },
    "error": null
}



{
    "success": true,
    "data": {
        "id": "5dfe30a3-0a38-403f-9b24-d4a8fd5527ef",
        "userId": "3439a8ef-513b-4c7d-ac19-f1d71f802349",
        "providerSlug": "gmail",
        "emailAddress": "krishna.toss.it@gmail.com",
        "displayName": "My Gmail",
        "label": "Personal",
        "incomingProtocol": "IMAP",
        "authType": "APP_PASSWORD",
        "status": "PENDING",
        "lastSyncAt": null,
        "lastError": null,
        "createdAt": "2026-12-15T16:20:53.822Z",
        "updatedAt": "2026-12-15T16:20:53.822Z"
    },
    "error": null
}


{
    "success": true,
    "data": {
        "id": "5dfe30a3-0a38-403f-9b24-d4a8fd5527ef",
        "userId": "3439a8ef-513b-4c7d-ac19-f1d71f802349",
        "providerSlug": "gmail",
        "emailAddress": "krishna.toss.it@gmail.com",
        "displayName": "My Gmail",
        "label": "Personal",
        "incomingProtocol": "IMAP",
        "authType": "APP_PASSWORD",
        "status": "VERIFIED",
        "lastSyncAt": null,
        "lastError": null,
        "createdAt": "2026-12-15T16:20:53.822Z",
        "updatedAt": "2026-12-15T16:21:49.434Z"
    },
    "error": null
}



{
    "success": true,
    "data": {
        "items": [
            {
                "id": "5633c4f1-95c4-4a04-9cd8-5069442a924c",
                "mailboxId": "5dfe30a3-0a38-403f-9b24-d4a8fd5527ef",
                "folder": "INBOX",
                "uid": 1001,
                "messageId": "<sample-5dfe30a3-0a38-403f-9b24-d4a8fd5527ef-1@seed.local>",
                "fromName": "GitHub Notifications",
                "fromAddress": "notifications@github.com",
                "toAddresses": [
                    {
                        "name": "",
                        "address": "krishna.toss.it@gmail.com"
                    }
                ],
                "ccAddresses": [],
                "subject": "Weekly Project Digest #1",
                "snippet": "Sample email #1 from GitHub Notifications — Weekly Project Digest",
                "date": "2026-12-15T16:13:09.776Z",
                "isRead": false,
                "isStarred": false,
                "hasAttachments": false,
                "createdAt": "2026-12-15T16:28:10.040Z"
            },
            {
                "id": "50d6783e-0886-4261-9a60-bb306d424d66",
                "mailboxId": "5dfe30a3-0a38-403f-9b24-d4a8fd5527ef",
                "folder": "INBOX",
                "uid": 1002,
                "messageId": "<sample-5dfe30a3-0a38-403f-9b24-d4a8fd5527ef-2@seed.local>",
                "fromName": "Stripe Billing",
                "fromAddress": "billing@stripe.com",
                "toAddresses": [
                    {
                        "name": "",
                        "address": "krishna.toss.it@gmail.com"
                    }
                ],
                "ccAddresses": [],
                "subject": "Invoice #INV-2026-0042 Ready #2",
                "snippet": "Sample email #2 from Stripe Billing — Invoice #INV-2026-0042 Ready",
                "date": "2026-12-15T15:58:09.776Z",
                "isRead": false,
                "isStarred": false,
                "hasAttachments": false,
                "createdAt": "2026-12-15T16:28:10.040Z"
            },
            {
                "id": "9f502a91-89fd-4a3d-957e-04036576a4d2",
                "mailboxId": "5dfe30a3-0a38-403f-9b24-d4a8fd5527ef",
                "folder": "INBOX",
                "uid": 1003,
                "messageId": "<sample-5dfe30a3-0a38-403f-9b24-d4a8fd5527ef-3@seed.local>",
                "fromName": "Alice Johnson",
                "fromAddress": "alice.johnson@example.com",
                "toAddresses": [
                    {
                        "name": "",
                        "address": "krishna.toss.it@gmail.com"
                    }
                ],
                "ccAddresses": [],
                "subject": "Design Review Feedback #3",
                "snippet": "Sample email #3 from Alice Johnson — Design Review Feedback",
                "date": "2026-12-15T15:43:09.776Z",
                "isRead": true,
                "isStarred": false,
                "hasAttachments": false,
                "createdAt": "2026-12-15T16:28:10.040Z"
            },
            {
                "id": "1d0ada4f-1bd4-4aa8-a2ac-28892fa1071c",
                "mailboxId": "5dfe30a3-0a38-403f-9b24-d4a8fd5527ef",
                "folder": "INBOX",
                "uid": 1004,
                "messageId": "<sample-5dfe30a3-0a38-403f-9b24-d4a8fd5527ef-4@seed.local>",
                "fromName": "Bob Smith",
                "fromAddress": "bob.smith@example.com",
                "toAddresses": [
                    {
                        "name": "",
                        "address": "krishna.toss.it@gmail.com"
                    }
                ],
                "ccAddresses": [],
                "subject": "Security Alert: New Login Detected #4",
                "snippet": "Sample email #4 from Bob Smith — Security Alert: New Login Detected",
                "date": "2026-12-15T15:28:09.776Z",
                "isRead": false,
                "isStarred": false,
                "hasAttachments": true,
                "createdAt": "2026-12-15T16:28:10.040Z"
            },
            {
                "id": "ed15b92c-a7aa-4003-80d3-5e00e913856c",
                "mailboxId": "5dfe30a3-0a38-403f-9b24-d4a8fd5527ef",
                "folder": "INBOX",
                "uid": 1005,
                "messageId": "<sample-5dfe30a3-0a38-403f-9b24-d4a8fd5527ef-5@seed.local>",
                "fromName": "Cloud Alerts",
                "fromAddress": "alerts@cloud.example.com",
                "toAddresses": [
                    {
                        "name": "",
                        "address": "krishna.toss.it@gmail.com"
                    }
                ],
                "ccAddresses": [],
                "subject": "Q4 Roadmap Planning Notes #5",
                "snippet": "Sample email #5 from Cloud Alerts — Q4 Roadmap Planning Notes",
                "date": "2026-12-15T15:13:09.776Z",
                "isRead": false,
                "isStarred": false,
                "hasAttachments": false,
                "createdAt": "2026-12-15T16:28:10.040Z"
            },
            {
                "id": "b36ae6ea-9600-4495-af3a-ae2be845ef2a",
                "mailboxId": "5dfe30a3-0a38-403f-9b24-d4a8fd5527ef",
                "folder": "INBOX",
                "uid": 1006,
                "messageId": "<sample-5dfe30a3-0a38-403f-9b24-d4a8fd5527ef-6@seed.local>",
                "fromName": "GitHub Notifications",
                "fromAddress": "notifications@github.com",
                "toAddresses": [
                    {
                        "name": "",
                        "address": "krishna.toss.it@gmail.com"
                    }
                ],
                "ccAddresses": [
                    {
                        "name": "Team",
                        "address": "team@example.com"
                    }
                ],
                "subject": "Weekly Project Digest #6",
                "snippet": "Sample email #6 from GitHub Notifications — Weekly Project Digest",
                "date": "2026-12-15T14:58:09.776Z",
                "isRead": true,
                "isStarred": false,
                "hasAttachments": false,
                "createdAt": "2026-12-15T16:28:10.040Z"
            },
            {
                "id": "3d538ee3-5fa3-4088-af7e-1e9fe6ff771d",
                "mailboxId": "5dfe30a3-0a38-403f-9b24-d4a8fd5527ef",
                "folder": "INBOX",
                "uid": 1007,
                "messageId": "<sample-5dfe30a3-0a38-403f-9b24-d4a8fd5527ef-7@seed.local>",
                "fromName": "Stripe Billing",
                "fromAddress": "billing@stripe.com",
                "toAddresses": [
                    {
                        "name": "",
                        "address": "krishna.toss.it@gmail.com"
                    }
                ],
                "ccAddresses": [],
                "subject": "Invoice #INV-2026-0042 Ready #7",
                "snippet": "Sample email #7 from Stripe Billing — Invoice #INV-2026-0042 Ready",
                "date": "2026-12-15T14:43:09.776Z",
                "isRead": false,
                "isStarred": true,
                "hasAttachments": false,
                "createdAt": "2026-12-15T16:28:10.040Z"
            },
            {
                "id": "fd330978-3e79-444a-ae3a-7d4179700dd8",
                "mailboxId": "5dfe30a3-0a38-403f-9b24-d4a8fd5527ef",
                "folder": "INBOX",
                "uid": 1008,
                "messageId": "<sample-5dfe30a3-0a38-403f-9b24-d4a8fd5527ef-8@seed.local>",
                "fromName": "Alice Johnson",
                "fromAddress": "alice.johnson@example.com",
                "toAddresses": [
                    {
                        "name": "",
                        "address": "krishna.toss.it@gmail.com"
                    }
                ],
                "ccAddresses": [],
                "subject": "Design Review Feedback #8",
                "snippet": "Sample email #8 from Alice Johnson — Design Review Feedback",
                "date": "2026-12-15T14:28:09.776Z",
                "isRead": false,
                "isStarred": false,
                "hasAttachments": true,
                "createdAt": "2026-12-15T16:28:10.040Z"
            },
            {
                "id": "fd10d318-6f54-4877-b5e1-c632bec5c25d",
                "mailboxId": "5dfe30a3-0a38-403f-9b24-d4a8fd5527ef",
                "folder": "INBOX",
                "uid": 1009,
                "messageId": "<sample-5dfe30a3-0a38-403f-9b24-d4a8fd5527ef-9@seed.local>",
                "fromName": "Bob Smith",
                "fromAddress": "bob.smith@example.com",
                "toAddresses": [
                    {
                        "name": "",
                        "address": "krishna.toss.it@gmail.com"
                    }
                ],
                "ccAddresses": [],
                "subject": "Security Alert: New Login Detected #9",
                "snippet": "Sample email #9 from Bob Smith — Security Alert: New Login Detected",
                "date": "2026-12-15T14:13:09.776Z",
                "isRead": true,
                "isStarred": false,
                "hasAttachments": false,
                "createdAt": "2026-12-15T16:28:10.040Z"
            },
            {
                "id": "4a1f1da0-b528-47a4-8713-e42aa708eea9",
                "mailboxId": "5dfe30a3-0a38-403f-9b24-d4a8fd5527ef",
                "folder": "INBOX",
                "uid": 1010,
                "messageId": "<sample-5dfe30a3-0a38-403f-9b24-d4a8fd5527ef-10@seed.local>",
                "fromName": "Cloud Alerts",
                "fromAddress": "alerts@cloud.example.com",
                "toAddresses": [
                    {
                        "name": "",
                        "address": "krishna.toss.it@gmail.com"
                    }
                ],
                "ccAddresses": [],
                "subject": "Q4 Roadmap Planning Notes #10",
                "snippet": "Sample email #10 from Cloud Alerts — Q4 Roadmap Planning Notes",
                "date": "2026-12-15T13:58:09.776Z",
                "isRead": false,
                "isStarred": false,
                "hasAttachments": false,
                "createdAt": "2026-12-15T16:28:10.040Z"
            },
            {
                "id": "5c8fd17d-b2c5-43fe-89e1-3cc2b666da91",
                "mailboxId": "5dfe30a3-0a38-403f-9b24-d4a8fd5527ef",
                "folder": "INBOX",
                "uid": 1011,
                "messageId": "<sample-5dfe30a3-0a38-403f-9b24-d4a8fd5527ef-11@seed.local>",
                "fromName": "GitHub Notifications",
                "fromAddress": "notifications@github.com",
                "toAddresses": [
                    {
                        "name": "",
                        "address": "krishna.toss.it@gmail.com"
                    }
                ],
                "ccAddresses": [],
                "subject": "Weekly Project Digest #11",
                "snippet": "Sample email #11 from GitHub Notifications — Weekly Project Digest",
                "date": "2026-12-15T13:43:09.776Z",
                "isRead": false,
                "isStarred": false,
                "hasAttachments": false,
                "createdAt": "2026-12-15T16:28:10.040Z"
            },
            {
                "id": "039aaedb-a05b-4002-9767-96543d2a8bb9",
                "mailboxId": "5dfe30a3-0a38-403f-9b24-d4a8fd5527ef",
                "folder": "INBOX",
                "uid": 1012,
                "messageId": "<sample-5dfe30a3-0a38-403f-9b24-d4a8fd5527ef-12@seed.local>",
                "fromName": "Stripe Billing",
                "fromAddress": "billing@stripe.com",
                "toAddresses": [
                    {
                        "name": "",
                        "address": "krishna.toss.it@gmail.com"
                    }
                ],
                "ccAddresses": [
                    {
                        "name": "Team",
                        "address": "team@example.com"
                    }
                ],
                "subject": "Invoice #INV-2026-0042 Ready #12",
                "snippet": "Sample email #12 from Stripe Billing — Invoice #INV-2026-0042 Ready",
                "date": "2026-12-15T13:28:09.776Z",
                "isRead": true,
                "isStarred": false,
                "hasAttachments": true,
                "createdAt": "2026-12-15T16:28:10.040Z"
            },
            {
                "id": "2c1579aa-b0a6-48b6-a84f-25e33fa13e4f",
                "mailboxId": "5dfe30a3-0a38-403f-9b24-d4a8fd5527ef",
                "folder": "INBOX",
                "uid": 1013,
                "messageId": "<sample-5dfe30a3-0a38-403f-9b24-d4a8fd5527ef-13@seed.local>",
                "fromName": "Alice Johnson",
                "fromAddress": "alice.johnson@example.com",
                "toAddresses": [
                    {
                        "name": "",
                        "address": "krishna.toss.it@gmail.com"
                    }
                ],
                "ccAddresses": [],
                "subject": "Design Review Feedback #13",
                "snippet": "Sample email #13 from Alice Johnson — Design Review Feedback",
                "date": "2026-12-15T13:13:09.776Z",
                "isRead": false,
                "isStarred": false,
                "hasAttachments": false,
                "createdAt": "2026-12-15T16:28:10.040Z"
            },
            {
                "id": "f5bacbd7-0192-468e-8fb8-8df957251c69",
                "mailboxId": "5dfe30a3-0a38-403f-9b24-d4a8fd5527ef",
                "folder": "INBOX",
                "uid": 1014,
                "messageId": "<sample-5dfe30a3-0a38-403f-9b24-d4a8fd5527ef-14@seed.local>",
                "fromName": "Bob Smith",
                "fromAddress": "bob.smith@example.com",
                "toAddresses": [
                    {
                        "name": "",
                        "address": "krishna.toss.it@gmail.com"
                    }
                ],
                "ccAddresses": [],
                "subject": "Security Alert: New Login Detected #14",
                "snippet": "Sample email #14 from Bob Smith — Security Alert: New Login Detected",
                "date": "2026-12-15T12:58:09.776Z",
                "isRead": false,
                "isStarred": true,
                "hasAttachments": false,
                "createdAt": "2026-12-15T16:28:10.040Z"
            },
            {
                "id": "130606cc-5f44-4dc2-99a7-2e61969c7bbb",
                "mailboxId": "5dfe30a3-0a38-403f-9b24-d4a8fd5527ef",
                "folder": "INBOX",
                "uid": 1015,
                "messageId": "<sample-5dfe30a3-0a38-403f-9b24-d4a8fd5527ef-15@seed.local>",
                "fromName": "Cloud Alerts",
                "fromAddress": "alerts@cloud.example.com",
                "toAddresses": [
                    {
                        "name": "",
                        "address": "krishna.toss.it@gmail.com"
                    }
                ],
                "ccAddresses": [],
                "subject": "Q4 Roadmap Planning Notes #15",
                "snippet": "Sample email #15 from Cloud Alerts — Q4 Roadmap Planning Notes",
                "date": "2026-12-15T12:43:09.776Z",
                "isRead": true,
                "isStarred": false,
                "hasAttachments": false,
                "createdAt": "2026-12-15T16:28:10.040Z"
            },
            {
                "id": "d8ff0bbe-f26d-41fd-b040-73213eb4549c",
                "mailboxId": "5dfe30a3-0a38-403f-9b24-d4a8fd5527ef",
                "folder": "INBOX",
                "uid": 1016,
                "messageId": "<sample-5dfe30a3-0a38-403f-9b24-d4a8fd5527ef-16@seed.local>",
                "fromName": "GitHub Notifications",
                "fromAddress": "notifications@github.com",
                "toAddresses": [
                    {
                        "name": "",
                        "address": "krishna.toss.it@gmail.com"
                    }
                ],
                "ccAddresses": [],
                "subject": "Weekly Project Digest #16",
                "snippet": "Sample email #16 from GitHub Notifications — Weekly Project Digest",
                "date": "2026-12-15T12:28:09.776Z",
                "isRead": false,
                "isStarred": false,
                "hasAttachments": true,
                "createdAt": "2026-12-15T16:28:10.040Z"
            },
            {
                "id": "08c4036a-6fd5-4e5c-9595-a9c5e0be1ff3",
                "mailboxId": "5dfe30a3-0a38-403f-9b24-d4a8fd5527ef",
                "folder": "INBOX",
                "uid": 1017,
                "messageId": "<sample-5dfe30a3-0a38-403f-9b24-d4a8fd5527ef-17@seed.local>",
                "fromName": "Stripe Billing",
                "fromAddress": "billing@stripe.com",
                "toAddresses": [
                    {
                        "name": "",
                        "address": "krishna.toss.it@gmail.com"
                    }
                ],
                "ccAddresses": [],
                "subject": "Invoice #INV-2026-0042 Ready #17",
                "snippet": "Sample email #17 from Stripe Billing — Invoice #INV-2026-0042 Ready",
                "date": "2026-12-15T12:13:09.776Z",
                "isRead": false,
                "isStarred": false,
                "hasAttachments": false,
                "createdAt": "2026-12-15T16:28:10.040Z"
            },
            {
                "id": "b8d255c4-552f-4e33-8425-8dc9dfbd3f20",
                "mailboxId": "5dfe30a3-0a38-403f-9b24-d4a8fd5527ef",
                "folder": "INBOX",
                "uid": 1018,
                "messageId": "<sample-5dfe30a3-0a38-403f-9b24-d4a8fd5527ef-18@seed.local>",
                "fromName": "Alice Johnson",
                "fromAddress": "alice.johnson@example.com",
                "toAddresses": [
                    {
                        "name": "",
                        "address": "krishna.toss.it@gmail.com"
                    }
                ],
                "ccAddresses": [
                    {
                        "name": "Team",
                        "address": "team@example.com"
                    }
                ],
                "subject": "Design Review Feedback #18",
                "snippet": "Sample email #18 from Alice Johnson — Design Review Feedback",
                "date": "2026-12-15T11:58:09.776Z",
                "isRead": true,
                "isStarred": false,
                "hasAttachments": false,
                "createdAt": "2026-12-15T16:28:10.040Z"
            },
            {
                "id": "f14ef7f2-73dc-4698-8884-4583c387f08a",
                "mailboxId": "5dfe30a3-0a38-403f-9b24-d4a8fd5527ef",
                "folder": "INBOX",
                "uid": 1019,
                "messageId": "<sample-5dfe30a3-0a38-403f-9b24-d4a8fd5527ef-19@seed.local>",
                "fromName": "Bob Smith",
                "fromAddress": "bob.smith@example.com",
                "toAddresses": [
                    {
                        "name": "",
                        "address": "krishna.toss.it@gmail.com"
                    }
                ],
                "ccAddresses": [],
                "subject": "Security Alert: New Login Detected #19",
                "snippet": "Sample email #19 from Bob Smith — Security Alert: New Login Detected",
                "date": "2026-12-15T11:43:09.776Z",
                "isRead": false,
                "isStarred": false,
                "hasAttachments": false,
                "createdAt": "2026-12-15T16:28:10.040Z"
            },
            {
                "id": "6df0b3f2-ad9f-4b70-b669-cfb26a6ec0b3",
                "mailboxId": "5dfe30a3-0a38-403f-9b24-d4a8fd5527ef",
                "folder": "INBOX",
                "uid": 1020,
                "messageId": "<sample-5dfe30a3-0a38-403f-9b24-d4a8fd5527ef-20@seed.local>",
                "fromName": "Cloud Alerts",
                "fromAddress": "alerts@cloud.example.com",
                "toAddresses": [
                    {
                        "name": "",
                        "address": "krishna.toss.it@gmail.com"
                    }
                ],
                "ccAddresses": [],
                "subject": "Q4 Roadmap Planning Notes #20",
                "snippet": "Sample email #20 from Cloud Alerts — Q4 Roadmap Planning Notes",
                "date": "2026-12-15T11:28:09.776Z",
                "isRead": false,
                "isStarred": false,
                "hasAttachments": true,
                "createdAt": "2026-12-15T16:28:10.040Z"
            },
            {
                "id": "9a55d641-d041-4364-aa71-a44856480602",
                "mailboxId": "5dfe30a3-0a38-403f-9b24-d4a8fd5527ef",
                "folder": "INBOX",
                "uid": 1021,
                "messageId": "<sample-5dfe30a3-0a38-403f-9b24-d4a8fd5527ef-21@seed.local>",
                "fromName": "GitHub Notifications",
                "fromAddress": "notifications@github.com",
                "toAddresses": [
                    {
                        "name": "",
                        "address": "krishna.toss.it@gmail.com"
                    }
                ],
                "ccAddresses": [],
                "subject": "Weekly Project Digest #21",
                "snippet": "Sample email #21 from GitHub Notifications — Weekly Project Digest",
                "date": "2026-12-15T11:13:09.776Z",
                "isRead": true,
                "isStarred": true,
                "hasAttachments": false,
                "createdAt": "2026-12-15T16:28:10.040Z"
            },
            {
                "id": "6b72df95-3193-4fbe-b2c1-d603e0b797b4",
                "mailboxId": "5dfe30a3-0a38-403f-9b24-d4a8fd5527ef",
                "folder": "INBOX",
                "uid": 1022,
                "messageId": "<sample-5dfe30a3-0a38-403f-9b24-d4a8fd5527ef-22@seed.local>",
                "fromName": "Stripe Billing",
                "fromAddress": "billing@stripe.com",
                "toAddresses": [
                    {
                        "name": "",
                        "address": "krishna.toss.it@gmail.com"
                    }
                ],
                "ccAddresses": [],
                "subject": "Invoice #INV-2026-0042 Ready #22",
                "snippet": "Sample email #22 from Stripe Billing — Invoice #INV-2026-0042 Ready",
                "date": "2026-12-15T10:58:09.776Z",
                "isRead": false,
                "isStarred": false,
                "hasAttachments": false,
                "createdAt": "2026-12-15T16:28:10.040Z"
            },
            {
                "id": "a71cd703-3f00-46d9-beee-78192b51752c",
                "mailboxId": "5dfe30a3-0a38-403f-9b24-d4a8fd5527ef",
                "folder": "INBOX",
                "uid": 1023,
                "messageId": "<sample-5dfe30a3-0a38-403f-9b24-d4a8fd5527ef-23@seed.local>",
                "fromName": "Alice Johnson",
                "fromAddress": "alice.johnson@example.com",
                "toAddresses": [
                    {
                        "name": "",
                        "address": "krishna.toss.it@gmail.com"
                    }
                ],
                "ccAddresses": [],
                "subject": "Design Review Feedback #23",
                "snippet": "Sample email #23 from Alice Johnson — Design Review Feedback",
                "date": "2026-12-15T10:43:09.776Z",
                "isRead": false,
                "isStarred": false,
                "hasAttachments": false,
                "createdAt": "2026-12-15T16:28:10.040Z"
            },
            {
                "id": "0ab488bf-4169-47e2-993b-92c2e980077b",
                "mailboxId": "5dfe30a3-0a38-403f-9b24-d4a8fd5527ef",
                "folder": "INBOX",
                "uid": 1024,
                "messageId": "<sample-5dfe30a3-0a38-403f-9b24-d4a8fd5527ef-24@seed.local>",
                "fromName": "Bob Smith",
                "fromAddress": "bob.smith@example.com",
                "toAddresses": [
                    {
                        "name": "",
                        "address": "krishna.toss.it@gmail.com"
                    }
                ],
                "ccAddresses": [
                    {
                        "name": "Team",
                        "address": "team@example.com"
                    }
                ],
                "subject": "Security Alert: New Login Detected #24",
                "snippet": "Sample email #24 from Bob Smith — Security Alert: New Login Detected",
                "date": "2026-12-15T10:28:09.776Z",
                "isRead": true,
                "isStarred": false,
                "hasAttachments": true,
                "createdAt": "2026-12-15T16:28:10.040Z"
            },
            {
                "id": "84793a38-8b0a-4a9f-92dd-7de8b6c07d4e",
                "mailboxId": "5dfe30a3-0a38-403f-9b24-d4a8fd5527ef",
                "folder": "INBOX",
                "uid": 1025,
                "messageId": "<sample-5dfe30a3-0a38-403f-9b24-d4a8fd5527ef-25@seed.local>",
                "fromName": "Cloud Alerts",
                "fromAddress": "alerts@cloud.example.com",
                "toAddresses": [
                    {
                        "name": "",
                        "address": "krishna.toss.it@gmail.com"
                    }
                ],
                "ccAddresses": [],
                "subject": "Q4 Roadmap Planning Notes #25",
                "snippet": "Sample email #25 from Cloud Alerts — Q4 Roadmap Planning Notes",
                "date": "2026-12-15T10:13:09.776Z",
                "isRead": false,
                "isStarred": false,
                "hasAttachments": false,
                "createdAt": "2026-12-15T16:28:10.040Z"
            }
        ],
        "nextCursor": "eyJkYXRlIjoiMjAyNi0xMi0xNVQxMDoxMzowOS43NzZaIiwiaWQiOiI4NDc5M2EzOC04YjBhLTRhOWYtOTJkZC03ZGU4YjZjMDdkNGUifQ"
    },
    "error": null
}


{
    "success": true,
    "data": {
        "id": "5633c4f1-95c4-4a04-9cd8-5069442a924c",
        "mailboxId": "5dfe30a3-0a38-403f-9b24-d4a8fd5527ef",
        "folder": "INBOX",
        "uid": 1001,
        "messageId": "<sample-5dfe30a3-0a38-403f-9b24-d4a8fd5527ef-1@seed.local>",
        "fromName": "GitHub Notifications",
        "fromAddress": "notifications@github.com",
        "toAddresses": [
            {
                "name": "",
                "address": "krishna.toss.it@gmail.com"
            }
        ],
        "ccAddresses": [],
        "subject": "Weekly Project Digest #1",
        "snippet": "Sample email #1 from GitHub Notifications — Weekly Project Digest",
        "date": "2026-12-15T16:13:09.776Z",
        "isRead": false,
        "isStarred": false,
        "hasAttachments": false,
        "createdAt": "2026-12-15T16:28:10.040Z",
        "bodyText": "Weekly Project Digest (#1)\n\nHello, this is sample email #1 from GitHub Notifications.",
        "bodyHtml": "<div>\n          <h2>Weekly Project Digest (#1)</h2>\n          <p>Hello, this is sample email #1 from GitHub Notifications.</p>\n          <p>Everything looks good for the upcoming release.</p>\n        </div>",
        "attachments": []
    },
    "error": null
}