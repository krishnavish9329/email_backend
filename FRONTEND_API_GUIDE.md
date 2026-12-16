# Email Client Backend — Frontend Integration & API Guide

Complete guide for the Frontend team covering architecture, authentication, encryption, end-to-end user flows, and every available API endpoint.

---

## 1. Base Configuration & Conventions

- **Base URL (Local Dev)**: `http://localhost:4000`
- **CORS & Cookies**: Backend allows `FRONTEND_URL` (default `http://localhost:3000`) with `credentials: true`. Always send `credentials: 'include'` (or `withCredentials: true` in Axios) on `/auth/login/jwt`, `/auth/refresh`, and `/auth/logout` so the `httpOnly` `refreshToken` cookie works.
- **Authorization Header**: All protected endpoints require:
  ```http
  Authorization: Bearer <accessToken>
  ```
- **Exposed Response Headers**:
  - `X-Request-Id` — Request correlation ID
  - `X-Custom-Info` — Login challenge code (`001`, `002`, `003`, `403`)

### Standard Response Envelope
Every endpoint returns JSON in this exact format:

**Success**
```json
{
  "success": true,
  "data": { ... },
  "error": null
}
```

**Error**
```json
{
  "success": false,
  "data": null,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Human-readable error message",
    "details": []
  }
}
```

---

## 2. End-to-End Flow (How Everything Works Together)

```text
1. Register (6 steps) ──▶ 2. Login (Encrypted) ──▶ 3. Resolve Provider (Gmail)
                                                            │
5. Inbox API (/emails) ◀── 4. Connect & Verify Mailbox ◀────┘
```

1. **User Registration**: User registers in 6 steps (`/auth/register/start` → email link → `verify-link` → `profile` → email OTP → `verify-otp` → `set-password`).
2. **User Login**: Frontend encrypts `{ username, password, ipAddress }` using CryptoJS (`PBKDF2` + `AES-256-CBC`) into `loginRequest` and calls `POST /auth/login/jwt`. Backend returns `accessToken` (15m) + sets `refreshToken` cookie (7d).
3. **Provider Lookup**: Frontend calls `GET /providers` or `GET /providers/resolve?email=user@gmail.com` to show supported providers and `requiredInputs` (`["emailAddress", "appPassword"]`).
4. **Connect & Verify Mailbox**:
   - User enters Gmail address + 16-digit Google App Password.
   - `POST /mailboxes` encrypts and stores credentials (`status: "PENDING"`).
   - `POST /mailboxes/:id/verify` tests real IMAP + SMTP login (`status: "VERIFIED"` or `"FAILED"` with a safe error message).
5. **Inbox UI**:
   - `GET /mailboxes/:id/emails` loads cursor-paginated email list (fast, no heavy HTML bodies).
   - `GET /emails/:id` loads full email with server-sanitized `bodyHtml` (XSS-safe) + attachment metadata.
   - `PATCH /emails/:id` marks read/unread or starred; `DELETE /emails/:id` soft-deletes locally.

---

## 3. Health & Readiness

### `GET /health`
Liveness check.
- **Auth**: Public
- **Response (`200`)**: `{ "status": "ok" }`

### `GET /ready`
Database readiness check (`SELECT 1` on PostgreSQL).
- **Auth**: Public
- **Response (`200`)**: `{ "status": "ready", "database": "connected" }`

---

## 4. Auth & Registration (`/auth`)

### 4.1 Multi-Step Registration

| Step | Method & Path | Body | Notes |
| :--- | :--- | :--- | :--- |
| 1 | `POST /auth/register/start` | `{ username, email, mobile }` | `mobile` must be 10-digit Indian (`^[6-9]\d{9}$`). Sends verification link with `?token=...` (30m TTL). Anti-enumeration response. |
| 2 | `POST /auth/register/resend-link` | `{ email }` | Optional. Resends verification link if registration is incomplete. |
| 3 | `POST /auth/register/verify-link` | `{ token }` | Validates link token and returns `{ username, email, mobile }` to prefill Step 4. |
| 4 | `POST /auth/register/profile` | `{ token, firstName, middleName?, lastName, email }` | Saves profile and sends 6-digit OTP to email (10m TTL, 60s resend cooldown). |
| 5 | `POST /auth/register/verify-otp` | `{ token, otp }` | Verifies 6-digit OTP (max 5 attempts). |
| 6 | `POST /auth/register/set-password` | `{ token, password, confirmPassword }` | Password: min 8 chars, 1 uppercase, 1 number, 1 special char. Creates User. |

---

### 4.2 Encrypted Login (`POST /auth/login/jwt`)
*(Backward-compatible alias: `POST /login/jwt`)*

Frontend must encrypt `{ username, password, ipAddress }` with `LOGIN_PASSPHRASE`:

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

- **Request Body**:
  ```json
  {
    "loginRequest": "<encrypted_string>",
    "otp": "123456"
  }
  ```
  *(Include `"otp"` only when responding to challenge `002` or `003`.)*

- **Success (`200`)** (also sets `httpOnly` `refreshToken` cookie):
  ```json
  {
    "success": true,
    "data": {
      "id": "user-uuid",
      "accessToken": "eyJ...",
      "username": "john.doe",
      "roles": ["USER"]
    },
    "error": null
  }
  ```

- **Login Challenge Headers (`X-Custom-Info`)**:
  - `001` (`DEVICE_APPROVAL_REQUIRED`): Unknown/unapproved IP — admin must approve via `POST /auth/devices/approve`.
  - `002` (`LOGIN_OTP_REQUIRED`): 2FA enabled — show OTP input and re-submit `/auth/login/jwt` with `{ loginRequest, otp }`.
  - `003` (`LOGIN_OTP_REQUIRED`): Account unverified — show OTP input and re-submit with `{ loginRequest, otp }`.
  - `403` (`ACCOUNT_EXPIRED`): Account expired.

### 4.3 Session & Device Endpoints

| Method & Path | Auth | Request / Notes |
| :--- | :--- | :--- |
| `POST /auth/refresh` | Cookie (`refreshToken`) | Rotates refresh token cookie and returns new `{ accessToken }`. |
| `POST /auth/logout` | Cookie (`refreshToken`) | Revokes refresh token and clears cookie. |
| `GET /auth/me` | Bearer JWT | Returns current user `{ id, username, roles }`. |
| `POST /auth/devices/approve` | Bearer JWT (`ADMIN`) | Body: `{ username, ipAddress }`. Approves device IP for login. |

---

## 5. Providers (`/providers`)

All provider routes require `Authorization: Bearer <accessToken>`. Host/port settings are never exposed to clients.

| Method & Path | Role | Description |
| :--- | :--- | :--- |
| `GET /providers` | User / Admin | Lists active providers (`id, slug, name, logoUrl, helpUrl, authType, supportedProtocols, requiredInputs`). |
| `GET /providers/resolve?email=user@gmail.com` | User / Admin | Resolves matching active provider from email domain. |
| `GET /providers/:slug` | User / Admin | Gets single active provider by slug (e.g., `gmail`). |
| `POST /providers` | User / Admin | Creates a provider (validates hosts against SSRF). |
| `PATCH /providers/:id` | Admin only | Updates provider config. |
| `DELETE /providers/:id` | Admin only | Soft-deletes provider (`isActive = false`). |

---

## 6. Mailboxes (`/mailboxes`)

All routes require `Authorization: Bearer <accessToken>`. Ownership is strictly enforced (another user's mailbox returns `404`). Passwords are encrypted with AES-256-GCM and **never returned** in responses.

> **Current Scope**: `gmail` provider, `IMAP` protocol, `APP_PASSWORD` auth only. `POP3` and `OAUTH2` are rejected with `400`.

### 6.1 `POST /mailboxes` — Connect a Mailbox
- **Body**:
  ```json
  {
    "providerSlug": "gmail",
    "emailAddress": "alice@gmail.com",
    "appPassword": "xxxx xxxx xxxx xxxx",
    "displayName": "Alice Gmail",
    "label": "Personal"
  }
  ```
- **Response (`201`)**:
  ```json
  {
    "success": true,
    "data": {
      "id": "mailbox-uuid",
      "userId": "user-uuid",
      "providerSlug": "gmail",
      "emailAddress": "alice@gmail.com",
      "displayName": "Alice Gmail",
      "label": "Personal",
      "incomingProtocol": "IMAP",
      "authType": "APP_PASSWORD",
      "status": "PENDING",
      "lastSyncAt": null,
      "lastError": null,
      "createdAt": "2026-12-15T16:00:00.000Z",
      "updatedAt": "2026-12-15T16:00:00.000Z"
    },
    "error": null
  }
  ```
- **Validations**:
  - Email domain must match provider (`MAILBOX_DOMAIN_MISMATCH`)
  - Max mailboxes per user enforced (`MAILBOX_LIMIT_EXCEEDED`, default `5`)
  - Duplicate `(userId, emailAddress)` rejected (`MAILBOX_ALREADY_EXISTS`)

### 6.2 `POST /mailboxes/:id/verify` — Verify IMAP & SMTP Login
- **Rate Limit**: 10 requests per 15 minutes per IP.
- **Success (`200`)**: Returns mailbox DTO with `status: "VERIFIED"` and `lastError: null`.
- **Failure (`400`, `MAILBOX_VERIFICATION_FAILED`)**: Persists `status: "FAILED"` and safe `lastError` (e.g., `"App password is incorrect or 2-Step Verification is not enabled"`).

### 6.3 `GET /mailboxes` — List User's Mailboxes
- **Response (`200`)**: Array of safe mailbox DTOs.

### 6.4 `PATCH /mailboxes/:id` — Update Mailbox
- **Body** (at least one field):
  ```json
  {
    "displayName": "Work Gmail",
    "label": "Work",
    "appPassword": "optional-new-app-password"
  }
  ```
  *(Updating `appPassword` re-encrypts it and resets `status` to `"PENDING"`.)*

### 6.5 `DELETE /mailboxes/:id` — Delete Mailbox
- **Response (`200`)**: `{ "deleted": true, "id": "mailbox-uuid" }` (cascades stored emails & attachment metadata).

---

## 7. Emails / Inbox API (`/mailboxes/:id/emails`, `/emails/:id`)

All routes require `Authorization: Bearer <accessToken>`. Ownership is verified via the parent mailbox.

### 7.1 `GET /mailboxes/:id/emails` — Cursor-Paginated Inbox List
- **Query Params**:
  - `limit`: `1..100` (default `25`)
  - `folder`: string (default `"INBOX"`)
  - `unread`: `"true" | "false"` (optional)
  - `q`: search string matching `subject`, `fromName`, `fromAddress`, `snippet` (optional, case-insensitive)
  - `cursor`: opaque cursor string from previous `nextCursor` (optional)
- **Response (`200`)** *(excludes `bodyText` and `bodyHtml` for fast list rendering)*:
  ```json
  {
    "success": true,
    "data": {
      "items": [
        {
          "id": "email-uuid",
          "mailboxId": "mailbox-uuid",
          "folder": "INBOX",
          "uid": 1001,
          "messageId": "<sample-1@seed.local>",
          "fromName": "GitHub Notifications",
          "fromAddress": "notifications@github.com",
          "toAddresses": [{ "name": "", "address": "alice@gmail.com" }],
          "ccAddresses": [],
          "subject": "Weekly Project Digest #1",
          "snippet": "Sample email #1 from GitHub Notifications",
          "date": "2026-12-15T15:45:00.000Z",
          "isRead": false,
          "isStarred": false,
          "hasAttachments": true,
          "createdAt": "2026-12-15T16:00:00.000Z"
        }
      ],
      "nextCursor": "eyJkYXRlIjoiMjAyNi0xMi0xNVQxNTo0NTowMC4wMDBaIiwiaWQiOiJlbWFpbC11dWlkIn0"
    },
    "error": null
  }
  ```
  *(Pass `nextCursor` as `?cursor=...` to fetch the next page. `nextCursor: null` means no more pages.)*

### 7.2 `GET /emails/:id` — Full Email Detail (Sanitized)
- **Query Params**:
  - `blockRemoteImages`: `"true" | "false"` (default `"false"` — set `"true"` to strip remote `http://` / `https://` `<img>` tags while keeping `cid:` inline images)
- **Response (`200`)** *(`bodyHtml` has `<script>`, `<iframe>`, `<form>`, `on*` handlers, and `javascript:` URLs stripped)*:
  ```json
  {
    "success": true,
    "data": {
      "id": "email-uuid",
      "mailboxId": "mailbox-uuid",
      "folder": "INBOX",
      "uid": 1004,
      "messageId": "<sample-4@seed.local>",
      "fromName": "Alice Johnson",
      "fromAddress": "alice.johnson@example.com",
      "toAddresses": [{ "name": "", "address": "alice@gmail.com" }],
      "ccAddresses": [],
      "subject": "Security Alert #4",
      "snippet": "...",
      "bodyText": "...",
      "bodyHtml": "<div>...</div>",
      "date": "2026-12-15T15:00:00.000Z",
      "isRead": false,
      "isStarred": false,
      "hasAttachments": true,
      "createdAt": "2026-12-15T16:00:00.000Z",
      "attachments": [
        {
          "id": "att-uuid",
          "filename": "report-4.pdf",
          "mimeType": "application/pdf",
          "size": 14336,
          "partId": "2",
          "contentId": null
        }
      ]
    },
    "error": null
  }
  ```

### 7.3 `PATCH /emails/:id` — Update Read / Starred Flags
- **Body** (at least one field):
  ```json
  {
    "isRead": true,
    "isStarred": true
  }
  ```
- **Response (`200`)**: Updated email list item DTO.

### 7.4 `DELETE /emails/:id` — Soft Delete Email
- **Response (`200`)**: `{ "deleted": true, "id": "email-uuid" }` (sets `is_deleted = true` locally; hidden from list & detail endpoints).

---

## 8. Common Error Codes

| Code | HTTP | Meaning |
| :--- | :--- | :--- |
| `VALIDATION_ERROR` | `400` | Invalid request body, params, query, or cursor |
| `UNAUTHORIZED` | `401` | Missing or invalid Bearer access token |
| `INVALID_TOKEN` / `TOKEN_EXPIRED` | `401` | Access/refresh token invalid or expired |
| `FORBIDDEN` | `403` | Insufficient role permissions |
| `NOT_FOUND` | `404` | Route not found |
| `RATE_LIMIT_EXCEEDED` | `429` | Too many requests |
| `MAILBOX_NOT_FOUND` | `404` | Mailbox does not exist or belongs to another user |
| `MAILBOX_ALREADY_EXISTS` | `409` | Email address already connected for this user |
| `MAILBOX_LIMIT_EXCEEDED` | `400` | User reached `MAX_MAILBOXES_PER_USER` |
| `MAILBOX_DOMAIN_MISMATCH` | `400` | Email domain does not match selected provider |
| `MAILBOX_VERIFICATION_FAILED` | `400` | IMAP/SMTP verification failed (safe message) |
| `UNSUPPORTED_PROTOCOL` | `400` | Only `IMAP` is supported currently |
| `UNSUPPORTED_AUTH_TYPE` | `400` | Only `APP_PASSWORD` is supported currently |
| `EMAIL_NOT_FOUND` | `404` | Email does not exist, was soft-deleted, or belongs to another user |

---

## 9. Dev Testing & Upcoming Modules

- **Postman Collection**: Import [postman_collection.json](file:///c:/Krishna/backend%20of%20email%20system/postman_collection.json) (includes auto-variable scripts for `accessToken`, `mailboxId`, and `emailId`).
- **Seed Sample Emails (Dev Only)**:
  ```bash
  npm run seed:emails -- --mailbox <mailbox-uuid>
  ```
- **Planned / Not Yet Implemented**:
  - `src/modules/sync/` & `src/jobs/` (Background IMAP sync via Redis + BullMQ, folder counts, attachment download)
  - `src/modules/smtp/` (Sending emails)
  - `src/modules/user/` (User profile management)
