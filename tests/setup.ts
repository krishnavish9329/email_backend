process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/email_client_test?schema=public';
process.env.JWT_ACCESS_SECRET = 'test_access_secret_key_at_least_32_chars';
process.env.JWT_REFRESH_SECRET = 'test_refresh_secret_key_at_least_32_chars';
process.env.LOGIN_PASSPHRASE = 'login_key_smpp_key';
process.env.FRONTEND_URL = 'http://localhost:3000';
process.env.MAILBOX_KEYS = JSON.stringify({
  v1: Buffer.alloc(32, 1).toString('base64'),
  v2: Buffer.alloc(32, 2).toString('base64'),
});
process.env.MAILBOX_KEY_CURRENT = 'v1';
process.env.MAX_MAILBOXES_PER_USER = '5';
process.env.IMAP_TIMEOUT_MS = '15000';
process.env.SMTP_VERIFY_TIMEOUT_MS = '15000';
