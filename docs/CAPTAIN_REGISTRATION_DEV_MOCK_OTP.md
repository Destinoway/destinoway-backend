# DEV Mock OTP Security Configuration

This document describes the temporary Main Backend test OTP (`998371`). It is disabled by default and was not configured or activated in any deployed environment as part of this change.

## Verification Flow

All mobile OTP verification paths use `verifyOTPService`:

- Customer mobile login: `POST /api/v1/customer/auth/otp/verify`
- Captain registration proof: `POST /api/v1/customer/auth/otp/verify-captain-registration`
- Customer profile mobile verification: `POST /api/v1/customer/profile/mobile/verify`

`POST /api/v1/customer/auth/otp/send` returns its existing success response without sending an SMS when test OTP is enabled in `APP_ENV=DEV` and the normalized E.164 mobile is allowlisted. It does not return the OTP. Non-allowlisted numbers and requests with test OTP disabled continue through Twilio. A verification uses the fixed code only if `APP_ENV=DEV`, the feature flag is enabled, the configured mobile allowlist contains the normalized E.164 number, and the submitted code exactly matches `DEV_TEST_OTP_CODE`. Otherwise verification goes to the existing Twilio Verify service. There is no Twilio-to-mock fallback on errors.

## Limits and Lockout Policy

The shared limiter runs before both mock and Twilio verification. Defaults are rolling windows; each accepted verification request is timestamped in Redis and expires after the window.

| Environment variable | Default | Behavior |
| --- | ---: | --- |
| `OTP_MAX_FAILED_ATTEMPTS` | `5` | Failed OTP checks per normalized mobile before lockout |
| `OTP_MAX_VERIFICATION_REQUESTS_PER_MOBILE` | `10` | Verification requests per normalized mobile |
| `OTP_MAX_VERIFICATION_REQUESTS_PER_IP` | `20` | Verification requests per client IP |
| `OTP_VERIFICATION_RATE_LIMIT_WINDOW_SECONDS` | `900` | Rolling request-rate window, in seconds |
| `OTP_VERIFICATION_LOCKOUT_SECONDS` | `900` | Failed-attempt counter expiry and lockout duration, in seconds |
| `OTP_VERIFICATION_LOCK_TTL_SECONDS` | `900` | Per-mobile distributed verification lease expiry, in seconds; must be at least `60` |
| `OTP_MOCK_OTP_CONSUMPTION_TTL_SECONDS` | `900` | How long a successful fixed code remains consumed for that mobile |

Values must be positive integers within implementation bounds; invalid values fail verification closed. The failed-attempt limit is bounded at 1-1,000, each request limit at 1-100,000, and every duration at 1-86,400 seconds. The distributed lease duration has a stricter 60-second minimum. The fifth failed OTP returns the normal invalid/expired response and starts a lockout. Further requests during a lockout, request limit, or concurrent per-mobile verification receive a generic 429 response. Wrong/expired Twilio checks and wrong mock-code submissions count as failures; Twilio 429 and provider/network errors do not count as an incorrect OTP. Request limits still apply to those requests.

Successful verification clears the mobile's failed-attempt state; request-rate windows are not reset. A successful mock OTP is atomically consumed once per normalized mobile for the consumption TTL. Replays are rejected and count as failures. The 10-minute Captain registration proof remains separately hashed, bound to the normalized mobile and country code, and single-use during registration.

## Shared Storage and Deployment Requirements

The limiter reuses the already-connected singleton exported by `src/config/redis.js` and executes atomic Redis Lua scripts through that client's `eval` method. It does not create another Redis client, use MongoDB, or fall back to process-local counters. Redis time drives the rolling window; all limiter keys are in a common Redis Cluster hash slot so each multi-key operation remains atomic. Rate, failure, lockout, lease, and consumed-code records expire automatically.

The existing Redis client continues to own endpoint selection and connection lifecycle: `REDIS_URL` takes precedence; otherwise it uses `REDIS_HOST` (default `localhost`) and `REDIS_PORT` (default `6379`). The OTP protection does not require separate Redis endpoint settings or change that precedence. The current DEV deployment context is a single EC2 instance with Main Backend in single-instance PM2 fork mode and Redis at `127.0.0.1:6379`. In this topology, `OTP_ABUSE_REDIS_SHARED=true` is an operator assertion that all Main Backend instances share the same Redis data; it is not automatic topology discovery. A future multi-instance deployment must use a common Redis endpoint shared by every Main Backend instance.

Set `OTP_ABUSE_REDIS_SHARED=true` only after confirming the operator's topology assertion. Set `OTP_ABUSE_HASH_SECRET` to at least 32 bytes of high-entropy secret material, identical across all instances. Do not log or expose it. Avoid rotating it during active rate-limit windows because the derived limiter keys will change.

The verification service returns 503 and does not call Twilio or accept the mock code if the shared-store assertion is absent, the existing Redis client is not connected, or Redis operations fail.

Per-IP limits use Express `req.ip`, with the existing `app.set("trust proxy", 1)` configuration. The application does not read `X-Forwarded-For` directly. Confirm the deployed path has exactly the trusted proxy hop expected by that setting; do not expose the app directly to untrusted clients while relying on forwarded addresses.

No new package or paid infrastructure dependency was added. Existing Redis availability is now required for both Twilio and mock mobile verification because both paths share the limiter. No Redis, MongoDB, or external service was contacted during development or tests.

## Environment Configuration

Mock OTP remains disabled unless explicitly enabled. Set these only in the DEV server's secure deployment configuration after the shared store requirements above are satisfied:

```text
APP_ENV=DEV
DEV_TEST_OTP_ENABLED=true
DEV_TEST_OTP_CODE=998371
DEV_TEST_OTP_ALLOWED_MOBILES=+919876543210
```

`DEV_TEST_OTP_ALLOWED_MOBILES` is a comma-separated list of E.164 numbers. Only numbers in this server-side list are eligible. Never put these settings in client-facing Hotel/Cab configuration or return the code in an API response.

The rate-limit and storage variables listed above apply to Twilio verification as well as mock verification. They have safe defaults except the shared-store assertion and HMAC secret, which are required explicitly.

### Enable

1. Confirm Redis is shared by all Main Backend instances and that `app.set("trust proxy", 1)` matches the actual proxy chain.
2. Set `OTP_ABUSE_REDIS_SHARED=true`, `OTP_ABUSE_HASH_SECRET`, and any required Redis connection settings in the secure deployment environment.
3. Configure the DEV-only variables above and a narrowly scoped E.164 allowlist.
4. Restart/redeploy through the normal approved process and verify without exposing the code or secrets.

This repository change does not perform those deployment steps.

### Disable

Set `DEV_TEST_OTP_ENABLED=false` (or remove the variable) and restart/redeploy through the normal approved process. Twilio verification continues through the shared limiter. Removing Redis or the HMAC secret while OTP traffic remains enabled causes all mobile OTP verification to fail closed with 503; coordinate infrastructure changes separately.

## Twilio Compatibility

The Twilio Verify implementation, credentials, and request payloads are unchanged. Non-allowlisted or disabled-mode OTP sends still use the existing Twilio verification-start call, and non-mock verification requests still call `checkTwilioVerification`; provider errors and 429 responses retain their current handling. The application limiter is an additional outer control and does not weaken Twilio's own limits.
