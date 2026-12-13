# Notification deployment

Use the existing dnms-voucher Worker. Preserve existing secrets and bindings.

Create a Google OAuth Web application client with redirect URI `https://dnms-voucher.nagineco.workers.dev/auth/callback`. Restrict access to your intended Google account.

From voucher-worker, in an authenticated Wrangler terminal:

```powershell
npx wrangler secret put DNMS_GOOGLE_CLIENT_ID
npx wrangler secret put DNMS_GOOGLE_CLIENT_SECRET
npx wrangler secret put DNMS_GOOGLE_ALLOWED_EMAIL
npx wrangler secret put DNMS_NOTIFICATION_INGEST_TOKEN
npx wrangler deploy
```

Use a randomly generated 32-byte or longer ingest secret. Set the same value as DNMS_NOTIFICATION_INGEST_TOKEN in the PC agent environment before launching it. Never commit secrets. The Android app does not need the ingest secret.

Verify POST /auth/start returns a Google authorization URL, unauthenticated GET /notifications returns 401, and existing voucher routes retain their behavior. Manual Chrome X post detection is not yet supported. Android foreground polling is not push notification delivery.
