# Phase 1: Captain Global Identity Registration

Date: 2026-12-03
Scope: Main Backend only
Status: Implemented

## Summary

The Main Backend now exposes a dedicated trusted Cab integration for creating or reusing a global User identity for Captain registration.

The endpoint does not create or activate a Customer or Captain actor assignment.

## Files Changed

- [src/app.js](/D:/DESTINOWAY/destinoway-backend/src/app.js)
- [src/modules/internalIdentity/captainIdentityRegistration.routes.js](/D:/DESTINOWAY/destinoway-backend/src/modules/internalIdentity/captainIdentityRegistration.routes.js)
- [src/modules/internalIdentity/captainIdentityRegistration.controller.js](/D:/DESTINOWAY/destinoway-backend/src/modules/internalIdentity/captainIdentityRegistration.controller.js)
- [src/modules/internalIdentity/captainIdentityRegistration.service.js](/D:/DESTINOWAY/destinoway-backend/src/modules/internalIdentity/captainIdentityRegistration.service.js)
- [src/modules/internalIdentity/captainIdentityRegistration.model.js](/D:/DESTINOWAY/destinoway-backend/src/modules/internalIdentity/captainIdentityRegistration.model.js)
- [src/modules/internalIdentity/mobileVerificationProof.model.js](/D:/DESTINOWAY/destinoway-backend/src/modules/internalIdentity/mobileVerificationProof.model.js)
- [src/modules/auth/customer-auth/auth.routes.js](/D:/DESTINOWAY/destinoway-backend/src/modules/auth/customer-auth/auth.routes.js)
- [src/modules/auth/customer-auth/otp/otp.controller.js](/D:/DESTINOWAY/destinoway-backend/src/modules/auth/customer-auth/otp/otp.controller.js)
- [src/modules/auth/customer-auth/otp/otp.service.js](/D:/DESTINOWAY/destinoway-backend/src/modules/auth/customer-auth/otp/otp.service.js)
- [test/internal-captain-registration.test.js](/D:/DESTINOWAY/destinoway-backend/test/internal-captain-registration.test.js)

No `.env` file or existing customer authentication/session source was changed.

## Endpoint

```text
POST /api/v1/internal/identity/captains/register
Header: x-cab-service-token
```

The mounted URL is assembled from the app mount `/api/v1/internal/identity` and child route `/captains/register`. No `/captain/register` route is retained as the canonical contract.

Authentication reuses the dedicated Cab credential boundary from [cabServiceAuth.middleware.js](/D:/DESTINOWAY/destinoway-backend/src/middleware/cabServiceAuth.middleware.js).

## Mobile OTP Verification Contract

Mandatory Captain mobile verification is performed by Main Backend using the existing Twilio Verify mechanism. A temporary DEV-only fixed test OTP can be enabled for an explicit allowlist, as described below.

1. `POST /api/v1/customer/auth/otp/send`
   - Existing OTP send endpoint.
2. `POST /api/v1/customer/auth/otp/verify-captain-registration`
   - Verifies the OTP through the shared Main Backend verification service.
   - Returns a short-lived, 64-character, 32-byte random mobile verification proof.

Example proof response:

```json
{
  "mobileVerificationProof": "<64-character random hex proof>",
  "expiresInSeconds": 600
}
```

The registration endpoint requires `mobileVerificationProof`. The proof is:

- issued only after server-side OTP verification succeeds
- bound by SHA-256 to normalized country code plus mobile
- valid for ten minutes
- stored by hash, not plaintext
- single-use
- consumed transactionally when identity registration or audit succeeds
- rejected for a different `requestKey`

The public Captain registration OTP endpoint does not call `findOrCreateAndMergeUser` and does not create a Customer or Captain actor assignment.

### Temporary DEV Test OTP

The shared mobile verification service supports a temporary test code only when all of the following are true:

- `APP_ENV=DEV` is explicitly set.
- `DEV_TEST_OTP_ENABLED=true`.
- `DEV_TEST_OTP_CODE=998371` is configured.
- The normalized mobile is in `DEV_TEST_OTP_ALLOWED_MOBILES`, a comma-separated list of E.164 numbers (for example `+919876543210`).
- The submitted code exactly matches the configured code.

Configuration example (set only in the DEV server's deployment configuration; this document does not activate it):

```text
APP_ENV=DEV
DEV_TEST_OTP_ENABLED=true
DEV_TEST_OTP_CODE=998371
DEV_TEST_OTP_ALLOWED_MOBILES=+919876543210
```

The feature flag defaults to disabled. Enabling it with `APP_ENV` missing or set to UAT, Production, or any unknown environment fails with a configuration error. Missing or invalid code/allowlist configuration also fails closed. For a wrong code or a mobile outside the allowlist, the request continues through the unchanged Twilio Verify check; Twilio errors, rate limits, and provider expiry behavior remain in effect. Sending OTPs still uses Twilio.

OTP abuse protection is now applied before both Twilio and mock verification. It uses shared Redis-backed rolling request limits, failed-attempt tracking, a temporary lockout, and a per-mobile distributed verification lease. The fixed code can be consumed once per mobile for the configured consumption TTL (15 minutes by default). See [CAPTAIN_REGISTRATION_DEV_MOCK_OTP.md](./CAPTAIN_REGISTRATION_DEV_MOCK_OTP.md) for all required storage, key, and limit settings.

The application returns a generic invalid/expired response for failed verification and a generic 429 response for rate limits, lockouts, or concurrent checks. OTPs are not stored or logged. Captain proof issuance remains downstream of successful verification; the existing mobile/country binding, 10-minute expiry, hashing, single-use consumption, and actor non-assignment behavior are unchanged.

Customer mobile login, Captain registration proof verification, and customer-profile mobile verification all call the shared Main Backend `verifyOTPService`. Hotel and Bus modules in this repository have no separate mobile OTP verification handlers. No Cab Backend source is present in this repository to inspect; external modules benefit only if they call the shared Main Backend verification endpoint. Email OTP uses a separate in-memory service and is not affected.

## Request Contract

```json
{
  "email": "optional@example.com",
  "mobileCountryCode": "+91",
  "mobile": "9876543210",
  "mobileVerificationProof": "<64-character proof>",
  "applicationReference": "cab-application-reference",
  "requestKey": "cab-register-operation-key"
}
```

Validation rules:

- A mobile and country code are mandatory.
- Email is optional.
- `mobileVerificationProof` is mandatory and must be 64 hexadecimal characters.
- `email` is trimmed and lowercased.
- `mobileCountryCode` is normalized to `+` plus calling digits.
- `mobile` is normalized using the existing `parseMobileNumber` behavior.
- `applicationReference` is required, 1-200 characters.
- `requestKey` is required, 8-128 characters, and limited to letters, digits, `.`, `_`, `:`, `-`.
- Unknown fields are rejected.
- Roles, permissions, actor assignments, passwords, account flags, and arbitrary User fields are rejected.

`mobileCountryCode` has no default in this API. `+91` is not injected internally.

## Success Response

New identity:

```json
{
  "success": true,
  "data": {
    "globalUserId": "mongo-object-id",
    "identityCreated": true,
    "existingIdentity": false,
    "actorStatus": "not_assigned",
    "applicationReference": "cab-application-reference"
  }
}
```

HTTP status:

- `201` for a new identity
- `200` for an existing identity or replay

The password and refresh token fields are never returned.

## Identity Reuse Rules

The service does not call `findOrCreateAndMergeUser`, because that service can create a Customer actor assignment.

Existing Captain registration logic:

1. Normalize email and mobile.
2. Validate the server-issued mobile verification proof.
3. Lookup email and mobile independently.
4. Reuse a verified mobile match as the primary identity.
5. Reuse an email match only when it does not conflict with a different mobile match or with an existing different mobile on the email account.
6. Reject inactive matches.
7. Reject mismatched country codes.
8. Reject email/mobile matches that point to different global Users.
9. Reject a supplied email that differs from the existing email on a mobile-matched User.
10. Add an optional free email or verified-proof mobile only into an empty contact field; never overwrite an existing verified contact.
11. Create a new `User` only when no matching identity exists.

New identities use `type: "customer"` because the existing User enum does not permit `captain` and the schema requires `type` while permitting a customer without a Role.

This field is not treated as a neutral placeholder. It has compatibility implications:

- customer middleware and profile code interpret `type: "customer"` in combination with the Customer actor assignment
- customer OTP/email/Google login calls `ensureCustomerAssignment`
- therefore a Captain applicant that later legitimately performs Customer login could receive a Customer actor
- this endpoint itself does not create or activate any Customer or Captain actor
- Admin/Staff role behavior is unaffected for existing Users

This choice preserves the current schema without introducing `captain` into `User.type`, and does not change existing Customer authentication behavior. No migration or separate actor grant is performed in this Phase.

No Captain or Customer actor collection/document is created or modified by the registration endpoint.

## Existing Customer Identity Inspection

The existing customer merge service is [auth.service.js](/D:/DESTINOWAY/destinoway-backend/src/modules/auth/customer-auth/auth.service.js).

It:

- creates or reuses a global User
- sets `type: "customer"`
- verifies provider data
- calls `ensureCustomerAssignment`
- creates an active `customer` actor assignment

That behavior is intentionally not reused by Captain registration.

The existing OTP, email, Google, JWT, session, and login implementations remain unchanged.

## Idempotency and Audit

The audit collection is [captainIdentityRegistration.model.js](/D:/DESTINOWAY/destinoway-backend/src/modules/internalIdentity/captainIdentityRegistration.model.js).

It stores:

- global User ID
- actor type label (`captain`)
- registration action
- Cab source
- application reference
- operation request key
- created/reused flags
- SHA-256 identifier/request fingerprint
- SHA-256 normalized mobile hash and country code
- SHA-256 optional email hash
- timestamp

Records are append-only.

Behavior:

- Same `requestKey` and matching application/fingerprint: replay the original result.
- Before replay success, reload the global User and require it to exist and be active.
- Replay verifies the registered mobile hash, verification state, and country code still belong to the User.
- Replay verifies the optional email association if email was supplied in the original request.
- Deleted, inactive, reassigned, or conflicting replay requests are rejected.
- Same `requestKey` with different identity/application: `IDEMPOTENCY_KEY_CONFLICT`.
- Same `applicationReference` associated with another identity: `APPLICATION_REFERENCE_CONFLICT`.
- Concurrent registration: Mongo unique indexes and transaction handling prevent duplicate audit/User outcomes where transaction support is available.
- Unsupported Mongo transactions fail closed with `503`.

## Main Error Codes

- `VALIDATION_ERROR`
- `INVALID_EMAIL`
- `INVALID_MOBILE`
- `INVALID_MOBILE_COUNTRY_CODE`
- `IDENTIFIER_REQUIRED`
- `INTERNAL_SERVICE_AUTH_FAILED`
- `INTERNAL_SERVICE_AUTH_NOT_CONFIGURED`
- `GLOBAL_USER_INACTIVE`
- `UNVERIFIED_IDENTIFIER_CONFLICT`
- `MOBILE_COUNTRY_CODE_CONFLICT`
- `IDENTITY_IDENTIFIER_CONFLICT`
- `IDEMPOTENCY_KEY_CONFLICT`
- `APPLICATION_REFERENCE_CONFLICT`
- `IDEMPOTENCY_OR_REFERENCE_CONFLICT`
- `IDENTITY_REGISTRATION_TRANSACTIONS_UNAVAILABLE`
- `MOBILE_IDENTIFIER_REQUIRED`
- `MOBILE_COUNTRY_CODE_REQUIRED`
- `VALID_MOBILE_VERIFICATION_PROOF_REQUIRED`
- `INVALID_OR_EXPIRED_MOBILE_VERIFICATION_PROOF`
- `MOBILE_VERIFICATION_PROOF_ALREADY_USED`
- `EMAIL_IDENTITY_CONFLICT`
- `IDENTIFIER_REASSIGNED`

Final response status and error shapes:

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request body is invalid"
  }
}
```

Cab service authentication failures use the existing Cab middleware contract:

```json
{
  "success": false,
  "error": {
    "code": "INTERNAL_SERVICE_AUTH_FAILED",
    "message": "Trusted service authentication failed"
  }
}
```

Missing Cab service configuration returns HTTP `503` with `INTERNAL_SERVICE_AUTH_NOT_CONFIGURED`.

## Tests and Results

The focused suite is [internal-captain-registration.test.js](/D:/DESTINOWAY/destinoway-backend/test/internal-captain-registration.test.js).

Covered scenarios:

- new Captain global identity
- exact canonical route mounting
- mobile and explicit country code required
- email optional
- mandatory mobile verification proof
- proof bound to normalized mobile and country
- proof replay rejected for another operation
- verified mobile reuse
- verified email reuse
- optional email conflict
- duplicate replay
- safe replay for inactive/deleted/reassigned/conflicting users
- existing Admin/Customer identity reuse
- conflicting email/mobile identities
- inactive identity
- invalid mobile/email
- unknown fields
- missing/invalid Cab credential
- no Customer or Captain actor assignment
- no password/token response fields
- concurrent duplicate registration

Run:

```text
node --test test/internal-captain-registration.test.js test/internal-captain-actors.test.js test/internal-token-validation.test.js test/user-actor-assignment.test.js test/actor-aware-authentication.test.js
```

Result:

```text
47 tests passed
0 tests failed
```

Build:

```text
npm run build
```

The Express repository has no build step and returned success.

Lint:

```text
npm run lint
```

The repository currently has no ESLint implementation and returned the placeholder success script.

## Security Considerations

- Cab authentication is required; public credentials are rejected.
- Unknown fields are rejected.
- Passwords and role/permission fields are never accepted.
- Responses contain no token or password data.
- Existing inactive users remain inactive.
- Existing unverified identifiers are not reused.
- Email/mobile identifier conflicts require no unsafe merge.
- Sensitive values are not stored in audit metadata.
- The request fingerprint uses a SHA-256 hash of normalized safe identifiers and application reference.

The implementation does not verify that application data is independently verified by Cab. Capturing a Cab application reference is not approval or activation.

## Remaining Approval/Activation Work

Phase 1 deliberately stops at global identity creation/reuse.

Not implemented:

- Captain operational lifecycle
- document/verification review
- Main Backend admin approval
- Captain actor activation
- Captain actor suspension/reactivation
- changes to existing grant/revoke behavior

## Remaining Limitations

- MongoDB transactions require a transaction-capable replica-set or sharded deployment. The implementation fails closed if transactions are unsupported.
- The public OTP proof endpoint uses the existing Twilio Verify configuration and does not itself issue actor assignments.
- Cab must obtain the proof by calling Main Backend's OTP verification endpoint; it must not fabricate or persist the proof itself.
- A proof issued for one mobile cannot be used for another normalized mobile or country code.
- A consumed proof cannot be used under another request key.
- New `type: "customer"` compatibility is intentional for the existing schema, but it must not be interpreted as a Customer actor assignment.

## Final Verdict

**READY FOR CAB REGISTRATION INTEGRATION**

The implementation now requires a Main Backend-issued, server-verified, mobile-bound, single-use OTP proof; safe replay reloads live identity state; and no Customer or Captain actor assignment is created during registration.
