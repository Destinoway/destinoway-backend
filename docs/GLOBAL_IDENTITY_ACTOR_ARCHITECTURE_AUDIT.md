# Global Identity / Actor Architecture Audit

Date: 2026-12-03
Scope: Main Backend (`destinoway-backend`)
Audit mode: architecture reference; actor-validation contract updated 2026-12-18

## Executive Summary

The Main Backend already has a global `User` collection and a separate `UserActorAssignment` collection. This is the correct architectural foundation: authentication identity remains in `User`, while module-specific actor status is stored in `UserActorAssignment`.

The implementation currently supports two actor types:

- `customer`
- `captain`

A Captain must not be represented by a second user collection or by `User.type === "captain"`: the existing `User.type` enum is `admin`, `staff`, and `customer`, and a Captain is not a Role in the current Role model. The existing Captain actor mechanism should therefore remain an assignment attached to a global `User`.

Major gaps remain:

- P0: No internal API creates or reuses a Main Backend global User for Captain registration.
- P0: The current Cab grant endpoint is a trusted activation endpoint, but the repository contains no verified Main Backend approval workflow proving that the Cab application was approved before activation.
- P1: There is no persisted Cab operational lifecycle in Main Backend or Cab integration code inspected here.
- P1: Internal grant and revoke payloads include `performedBy` supplied by the trusted caller, not an authenticated Main Backend actor or administrator identity.
- P1: Global customer identity merging is spread across OTP, email, and Google flows and relies on unique indexes plus best-effort duplicate-race handling.
- P1: Legacy access tokens are supported until a configured cutoff, so compatibility behavior must be explicitly preserved or ended.
- P2: Customer, Hotel, and Bus customer module boundaries are not represented explicitly beyond the shared `customer` actor assignment.

## A. Existing User Schema

### Global User model

The global user model is [user.model.js](/D:/DESTINOWAY/destinoway-backend/src/modules/user/user.model.js).

Notable fields:

- `_id`: MongoDB ObjectId, the global user identity.
- `name`
- `nationality`, `maritalStatus`, `anniversary`, `dateOfBirth`, `city`, `state`, `gender`
- `email`: sparse unique lowercase indexed field
- `mobileCountryCode`: defaults to `+91`
- `mobile`: sparse unique indexed field
- `type`: enum `admin`, `staff`, `customer`
- `password`: not selected by default
- `role`: required for non-customer users, references `Role`
- `providers`: `email`, `otp`, `google`
- `googleId`: sparse unique field
- `avatar`
- `profileCompleted`
- `profilePopupDismissed`
- `isActive`
- `isEmailVerified`
- `isMobileVerified`
- `refreshToken`: legacy plaintext field

The schema is suitable for a shared identity across customer and Captain actors. It is not suitable for changing `type` to `captain`, because that enum would be incompatible with existing Role requirements and the customer/staff/admin logic.

### Account status

`isActive` is the global account status. Both public and internal validation paths reject inactive users.

Existing status checks include:

- customer middleware rejects `isActive === false`
- refresh-session validation rejects inactive users
- V1 customer token validation rejects inactive users
- V2 actor validation rejects inactive users
- Captain grant/revoke rejects inactive users
- admin/staff middleware rejects inactive users
- session refresh rejects inactive or role-inactive users

The schema has no dedicated suspended, banned, deleted, or pending-registration status. Suspension must currently be modeled as `isActive` unless a separate lifecycle is added for global identity.

### Password behavior

Customer registration/login uses OTP or Google in the inspected flows. No customer password is expected or required.

Staff passwords are:

- required by `createStaff`
- hashed with `bcryptjs`, cost 10
- stored in `password`
- excluded by `select: false`

The login implementation uses `bcrypt.compare`.

Relevant files:

- [user.service.js](/D:/DESTINOWAY/destinoway-backend/src/modules/user/user.service.js)
- [auth.service.js](/D:/DESTINOWAY/destinoway-backend/src/modules/auth/admin-auth/auth.service.js)

### Role and permission model

[role.model.js](/D:/DESTINOWAY/destinoway-backend/src/modules/role/role.model.js) defines:

- `name`
- `type`: `admin`, `staff`, `customer`
- arbitrary `permissions` Mixed object
- `isActive`
- `isSystemRole`

Roles are associated with `User.role` for non-customer users. Customer users normally do not require a Role.

Actor assignments are distinct from Role permissions:

- Role: admin/staff authorization model
- Actor: whether a global User may act as customer/captain
- Account status: `isActive`

The captain role must not be implemented by changing `User.type` or assigning a Captain Role containing elevated permissions.

## B. Customer Identity Flow

### Registration/login methods

Customer auth is mounted at `/api/v1/customer/auth/` by [app.js](/D:/DESTINOWAY/destinoway-backend/src/app.js).

Routes from [auth.routes.js](/D:/DESTINOWAY/destinoway-backend/src/modules/auth/customer-auth/auth.routes.js):

- `POST /api/v1/customer/auth/otp/send`
- `POST /api/v1/customer/auth/otp/verify`
- `POST /api/v1/customer/auth/email/send`
- `POST /api/v1/customer/auth/email/verify`
- `POST /api/v1/customer/auth/google`
- `POST /api/v1/customer/auth/refresh`
- `POST /api/v1/customer/auth/logout`
- `POST /api/v1/customer/auth/logout-all`
- `GET /api/v1/customer/auth/sessions`
- `DELETE /api/v1/customer/auth/sessions/:sessionId`

### OTP/customer creation

OTP verification calls `findOrCreateAndMergeUser` with `provider: "otp"`.

The service:

1. Normalizes mobile and country code.
2. Searches by `mobile`.
3. Updates and reuses an existing customer if found.
4. Creates `{ mobile, mobileCountryCode, providers: ["otp"], type: "customer", isMobileVerified: true, isActive: true }` if absent.
5. Ensures a `customer` actor assignment.

### Email/customer creation

Email OTP verification calls the same merge service with `provider: "email"`.

An existing email is reused and marked verified. A new user is created with `type: "customer"`, `providers: ["email"]`, `isEmailVerified: true`, and `isActive: true`.

### Google/customer creation

Google login searches/merges by Google ID and email:

- an existing Google ID is reused
- an existing email is updated with Google ID/avatar/name and provider
- otherwise a new customer is created

The merge behavior may link identities if one of the identifiers already belongs to a customer.

### Global userId

The global userId is `User._id`, serialized as a MongoDB ObjectId string in API responses and JWT `id` claims.

### Customer actor assignment

`ensureCustomerAssignment` is called after customer find/create/merge.

It creates or preserves a unique `{ userId, actorType: "customer" }` assignment with:

- `status: "active"` or existing status
- `grantSource: "customer-auth"`
- `grantReference: null`
- `grantedBy: "main-backend:customer-auth"`

A revoked customer assignment is not silently reactivated by login. The only customer-assignment creation path observed is customer authentication.

### JWT behavior

Access and refresh tokens are HS256 JWTs.

JWT claims include:

- `id`: global User ObjectId
- `tokenType`
- issuer
- audience
- optional session family claims

JWT payloads do not include `actorType`, `roles`, or permissions for customer actors. Actor status is resolved from database assignments at authorization time.

Session refresh also verifies live global account and customer assignment status.

Password and token exposure:

- password fields are excluded from normal reads
- internal profile allowlist excludes password and refresh token
- internal customer ID/identity responses do not include password data

### Customer duplicate creation

The customer service relies on sparse unique indexes for email/mobile/googleId and also catches duplicate-key race behavior in Google login.

Potential duplicate-account risks remain:

- OTP/email/mobile merge is separated by provider but linked by identifier matching.
- Country-code mismatch assertions are used for existing mobile users.
- Concurrent provider merges are not fully serialized by the find/create service.
- Google login has a broad duplicate fallback by email or Google ID.

There is no general single internal customer identity creation endpoint or cross-provider idempotency key.

## C. Captain Identity Flow

A global Captain is represented conceptually as:

```text
User (global identity)
  + UserActorAssignment(actorType="captain", status="active/revoked")
```

The existing Captain flow does not create a second account:

- `User.type` remains `customer` or another existing non-customer type.
- A Captain is added through `UserActorAssignment`.
- Cab operational profile data belongs outside `User`.

Current Captain assignment fields are defined in [userActorAssignment.model.js](/D:/DESTINOWAY/destinoway-backend/src/modules/user/userActorAssignment.model.js):

- `userId`
- `actorType`
- `status`: `active` or `revoked`
- `grantSource`
- `grantReference`
- `grantedAt`
- `grantedBy`
- `revokedAt`
- `revokedBy`
- `revokeReference`

The audit model is append-only and records:

- `operationKey`
- `action`
- `source`
- `reference`
- `performedBy`
- `timestamp`

Relevant files:

- [userActorAssignment.service.js](/D:/DESTINOWAY/destinoway-backend/src/modules/user/userActorAssignment.service.js)
- [userActorAssignmentAudit.model.js](/D:/DESTINOWAY/destinoway-backend/src/modules/user/userActorAssignmentAudit.model.js)

### Existing limits

- There is no Captain registration API that creates a global User.
- No existing API verifies Cab's application approval state before assigning the Captain actor.
- No Main Backend administrator identity is encoded in `grantCaptainAssignment`; `performedBy` is caller payload.
- There is no state for documents, verification, admin review, or approved-pending-activation.

## D. Existing Internal API Inventory

| Endpoint | Mount | Authentication | Purpose |
|---|---|---|---|
| `POST /api/v1/internal/auth/validate-token` | V1 internal auth | `x-internal-service-token` | Customer access-token validation |
| `POST /api/v1/internal/auth/customer-profile` | V1 internal auth | `x-internal-service-token` | Customer profile allowlist |
| `POST /api/v2/internal/auth/validate-token` | V2 internal auth | customer: internal or Cab token; captain: Cab token | Actor-aware access-token validation |
| `POST /api/v1/internal/actors/captain/grant` | V1 internal actors | `x-cab-service-token` | Create/activate Captain assignment |
| `POST /api/v1/internal/actors/captain/revoke` | V1 internal actors | `x-cab-service-token` | Revoke Captain assignment |

## E. API Request/Response Contracts

### `POST /api/v1/internal/auth/validate-token`

Controller: [internalAuth.controller.js](/D:/DESTINOWAY/destinoway-backend/src/modules/internalAuth/internalAuth.controller.js)

Service: [internalAuth.service.js](/D:/DESTINOWAY/destinoway-backend/src/modules/internalAuth/internalAuth.service.js)

Middleware: [internalServiceAuth.middleware.js](/D:/DESTINOWAY/destinoway-backend/src/middleware/internalServiceAuth.middleware.js)

Route: [internalAuth.routes.js](/D:/DESTINOWAY/destinoway-backend/src/modules/internalAuth/internalAuth.routes.js)

Request:

```json
{
  "accessToken": "string"
}
```

Validation:

- unknown fields rejected
- accessToken required, 1-8192 characters
- malformed body returns `{ "valid": false }`

Authentication:

- header `x-internal-service-token`
- 64-character hexadecimal 32-byte secret
- 503 if not configured
- 401 if invalid

Response success:

```json
{
  "valid": true,
  "identity": {
    "userId": "<global-user-id>",
    "type": "customer"
  }
}
```

Failure:

- invalid token/payload/account/assignment: currently often `{ "valid": false }`
- inactive customer or missing/revoked assignment is not distinguished by this V1 contract

The V1 endpoint validates live global account status and live active customer assignment.

### `POST /api/v1/internal/auth/customer-profile`

Controller: [internalAuth.controller.js](/D:/DESTINOWAY/destinoway-backend/src/modules/internalAuth/internalAuth.controller.js)

Service: [internalAuth.service.js](/D:/DESTINOWAY/destinoway-backend/src/modules/internalAuth/internalAuth.service.js)

Request:

```json
{
  "accessToken": "string"
}
```

Success shape is based on the shared `sendSuccess` wrapper:

```json
{
  "profile": {
    "name": "string|null",
    "email": "string|null",
    "mobileCountryCode": "string|null",
    "mobile": "string|null",
    "avatar": "string|null"
  }
}
```

The exact wrapper fields should be confirmed against the shared package response implementation. The inspected service explicitly returns only those profile fields.

Failure:

- malformed body: `{ "valid": false }`
- invalid/expired token or inactive/missing-revoked customer assignment: `{ "valid": false }`
- internal auth failure is handled as 401/503 by middleware

### `POST /api/v2/internal/auth/validate-token`

Controller: [internalAuthV2.controller.js](/D:/DESTINOWAY/destinoway-backend/src/modules/internalAuth/internalAuthV2.controller.js)

Service: [internalAuth.service.js](/D:/DESTINOWAY/destinoway-backend/src/modules/internalAuth/internalAuth.service.js)

Middleware: [actorValidationServiceAuth.middleware.js](/D:/DESTINOWAY/destinoway-backend/src/middleware/actorValidationServiceAuth.middleware.js)

Request:

```json
{
  "accessToken": "string",
  "requestedActor": "customer|captain",
  "requestId": "string"
}
```

Validation:

- unknown fields rejected
- accessToken 1-8192 characters
- requestedActor required and limited to `customer` or `captain`
- requestId 1-128 characters

Authentication:

- `customer` accepts `x-internal-service-token` or the authenticated Cab service's `x-cab-service-token`
- `captain` requires `x-cab-service-token`
- unsupported actor returns 400
- missing/malformed service configuration returns 503
- credential mismatch returns 401

Success:

```json
{
  "valid": true,
  "identity": {
    "globalUserId": "<global-user-id>",
    "requestedActor": "customer|captain",
    "assignmentStatus": "active",
    "accountStatus": "active",
    "mobileVerified": true,
    "mobileCountryCode": "+91",
    "mobile": "9876543210"
  },
  "permittedActors": ["customer", "captain"]
}
```

`mobileVerified` is always present. Verified mobile fields are returned only
for verified `customer` actor validation; the phone fields are `null` for
Captain actor validation and for unverified accounts.
The Captain-registration OTP route ensures an active customer assignment before
issuing the session, but does not grant a Captain assignment.

Error shape:

```json
{
  "valid": false,
  "error": {
    "code": "<machine-code>",
    "message": "<human-message>"
  }
}
```

Error codes include:

- `VALIDATION_ERROR`
- `UNSUPPORTED_ACTOR`
- `INTERNAL_SERVICE_UNAUTHORIZED`
- `INTERNAL_SERVICE_CONFIGURATION_ERROR`
- `INVALID_ACCESS_TOKEN`
- `INVALID_TOKEN_PURPOSE`
- `GLOBAL_USER_NOT_FOUND`
- `GLOBAL_ACCOUNT_INACTIVE`
- `ACTOR_ASSIGNMENT_NOT_FOUND`
- `ACTOR_ASSIGNMENT_REVOKED`
- `TOKEN_VALIDATION_CONFIGURATION_ERROR`
- `ACTOR_VALIDATION_UNAVAILABLE`

This endpoint rejects a refresh or email-verification token as a wrong token purpose.

### `POST /api/v1/internal/actors/captain/grant`

Controller: [internalActors.controller.js](/D:/DESTINOWAY/destinoway-backend/src/modules/internalActors/internalActors.controller.js)

Service: [userActorAssignment.service.js](/D:/DESTINOWAY/destinoway-backend/src/modules/user/userActorAssignment.service.js)

Middleware: [cabServiceAuth.middleware.js](/D:/DESTINOWAY/destinoway-backend/src/middleware/cabServiceAuth.middleware.js)

Route: [internalActors.routes.js](/D:/DESTINOWAY/destinoway-backend/src/modules/internalActors/internalActors.routes.js)

Request:

```json
{
  "globalUserId": "<24-character hex ObjectId>",
  "grantReference": "Cab application/reference",
  "operationKey": "cab-operation-key",
  "performedBy": "Cab actor identifier"
}
```

Validation:

- unknown fields rejected
- ObjectId-shaped `globalUserId`
- `operationKey` 8-128 characters, limited to letters, digits, `.`, `_`, `:`, `-`
- `performedBy` 1-128 characters
- `grantReference` 1-200 characters
- no role or permission fields are accepted

Authentication:

- header `x-cab-service-token`
- accepts primary or optional previous Cab service secret
- 503 if configuration or previous-secret configuration is invalid
- 401 if credential is missing or incorrect

Success:

```json
{
  "success": true,
  "data": {
    "globalUserId": "<global-user-id>",
    "actorType": "captain",
    "status": "active",
    "operationKey": "<operation-key>",
    "replayed": false
  }
}
```

Replay returns HTTP 200 and `replayed: true`. A first grant returns HTTP 201.

Idempotency:

- same `operationKey` replay returns the original result only if action/user/reference/performedBy/source match
- conflicting operationKey reuse returns 409
- concurrent requests retry audit-index races once
- grant reference is unique to a Captain assignment/user
- active duplicate grant returns 409
- same grant reference on a revoked assignment requires a new grant reference
- Mongo transactions fail closed with 503 if unsupported

Error codes include:

- `VALIDATION_ERROR`
- `INTERNAL_SERVICE_AUTH_FAILED`
- `INTERNAL_SERVICE_AUTH_NOT_CONFIGURED`
- `INVALID_GLOBAL_USER_ID`
- `GLOBAL_USER_NOT_FOUND`
- `GLOBAL_USER_INACTIVE`
- `IDEMPOTENCY_KEY_CONFLICT`
- `ACTOR_REFERENCE_CONFLICT`
- `CAPTAIN_ASSIGNMENT_ALREADY_ACTIVE`
- `NEW_GRANT_REFERENCE_REQUIRED`
- `IDEMPOTENCY_OR_REFERENCE_CONFLICT`
- `ACTOR_ASSIGNMENT_TRANSACTIONS_UNAVAILABLE`

### `POST /api/v1/internal/actors/captain/revoke`

Controller and middleware are the same as grant.

Request:

```json
{
  "globalUserId": "<24-character hex ObjectId>",
  "revokeReference": "Cab suspension/reference",
  "operationKey": "cab-operation-key",
  "performedBy": "Cab actor identifier"
}
```

Success:

```json
{
  "success": true,
  "data": {
    "globalUserId": "<global-user-id>",
    "actorType": "captain",
    "status": "revoked",
    "operationKey": "<operation-key>",
    "replayed": false
  }
}
```

Idempotency:

- a repeated operationKey replay returns HTTP 200 and `replayed: true`
- conflicting operationKey reuse returns 409
- revoking an already revoked assignment is not defined by an assignment update, but is replayed if the original operation event is found
- revoking a missing Captain assignment returns 404
- no changes are made to global `User.isActive` or customer assignment

Error codes include:

- `VALIDATION_ERROR`
- `CAPTAIN_ASSIGNMENT_NOT_FOUND`
- `GLOBAL_USER_NOT_FOUND`
- `GLOBAL_USER_INACTIVE`
- `IDEMPOTENCY_KEY_CONFLICT`
- `ACTOR_REFERENCE_CONFLICT`
- `ACTOR_ASSIGNMENT_TRANSACTIONS_UNAVAILABLE`

## F. Missing Integration Contracts

1. **Create Captain global identity**
   - No internal endpoint accepts registration data and creates/reuses a `User`.
   - No duplicate identity key or approval transaction is defined.

2. **Bind Captain registration to identity**
   - No contract defines whether Cab's application identifier maps to `email`, `mobile`, or external Captain ID.
   - No contract defines a canonical preferred identifier or conflict behavior.

3. **Separate registration and activation**
   - `User` creation must not activate Captain.
   - Existing grant behavior currently activates immediately after Cab service authentication.

4. **Approval authority**
   - No Main Backend authenticated administrator approval endpoint is visible.
   - `performedBy` is not cryptographically tied to an authenticated Main Backend admin.

5. **Captain lifecycle**
   - Only `active/revoked` exists as assignment status.
   - Cab operational states are absent.

6. **Reactivation**
   - No distinguished suspended/reactivation state or approval chain.

7. **Cross-module customer identity**
   - No explicit common `customer` registration contract for hotel/bus/cab clients.

## G. Recommended Architecture

### Identity model

Use the existing `User` as the sole global account record:

- global identity, verification, account status, common profile fields
- unique email/mobile/google identity as appropriate
- no Captain password field or Captain collection

Use `UserActorAssignment` for actor state:

- `customer`
- `captain`
- future service-provider actors

Keep module operational profile documents in Cab, Hotel, Bus, or future module databases:

- Cab driver profile and vehicles belong to Cab
- Cab application verification/document state belongs to Cab
- Bus/hotel customer preferences belong to Bus/Hotel only if not truly global

### Captain registration

Recommendation: add a new internal Main Backend API rather than reuse customer or grant APIs.

Recommended endpoint shape:

```text
POST /api/v1/internal/identity/captains/register
```

For example:

```json
{
  "requestId": "cab-idempotency-key",
  "applicationId": "cab-application-id",
  "identity": {
    "mobileCountryCode": "+91",
    "mobile": "..."
  },
  "contact": {
    "email": "..."
  }
}
```

Rules:

- authenticate as Cab via a dedicated service credential
- require an idempotency key
- search by canonical normalized email/mobile before create
- run a single transaction or compensating workflow
- create/reuse `User`
- never create or activate the Captain assignment in this endpoint
- return `globalUserId`, `identityCreated`, `existingIdentity`, and `actorStatus: "not_assigned"`
- do not return password or token data
- reject arbitrary role/permission fields
- record source and application reference in an append-only audit event

A captain account may have a password only if the project deliberately chooses password login. The Main Backend should own that credential; Cab should never set or read it.

### Approval and activation

Use an authenticated, authorized Main Backend admin approval endpoint:

```text
POST /api/v1/internal/actors/captain/activate
```

Activation must require:

- Main Backend admin JWT or a stronger signed administrative service credential
- `captain.approve` permission or explicit admin role check
- an immutable Cab approval/application reference
- a reactivation reason when revoked
- idempotency
- append-only audit data

Cab may request, display, and manage operational workflow, but it must not be the sole approver. The existing Cab grant endpoint can remain as a compatibility adapter only if it is changed to require a previously recorded Main Backend approval event rather than directly activating.

### Lifecycle mapping

Cab operational lifecycle:

- `REGISTERED`
- `DOCUMENTS_PENDING`
- `VERIFICATION_PENDING`
- `ADMIN_REVIEW`
- `APPROVED_PENDING_ACTIVATION`
- `ACTIVE`
- `REJECTED`
- `SUSPENDED`
- `REACTIVATION_PENDING`

Main global identity/actor mapping:

- `REGISTERED` or later: global `User` may exist; Captain assignment absent or revoked
- `DOCUMENTS_PENDING`, `VERIFICATION_PENDING`, `ADMIN_REVIEW`: actor assignment absent
- `APPROVED_PENDING_ACTIVATION`: Cab approval state approved; assignment absent until activation
- `ACTIVE`: assignment `active`
- `REJECTED`: no active assignment
- `SUSPENDED`: assignment `revoked` and Cab profile suspension state
- `REACTIVATION_PENDING`: no active assignment until reactivation approval

Global `User.isActive` is separate from actor assignment:

- `isActive=false`: login and all actors disabled
- Captain assignment revoked: Captain actor disabled but global identity/login may remain customer-capable
- Customer assignment revoked: customer actor disabled but Captain assignment may remain active

## H. Security Gaps

### P0

1. **Missing trusted global identity creation API**
   - Cab cannot safely create/reuse a Captain identity through an existing contract.
   - Direct insert behavior would duplicate or split identity ownership.

2. **Cab grant activation lacks a visible Main Backend approval workflow**
   - The Cab service token alone can activate a Captain assignment.
   - `grantReference` and `performedBy` are caller-provided strings rather than signed proof of Main Backend admin approval.

### P1

1. **grant `performedBy` is caller identity, not authenticated admin identity**
   - Cab service authentication establishes service identity, not the actor who approved a Captain.

2. **No Captain operational lifecycle persistence**
   - assignment status cannot describe verification or approval states.

3. **Customer merge duplicate race**
   - unique indexes protect many fields, but cross-provider merging is not a complete identity-resolution transaction.

4. **Internal V1 customer endpoints use coarse failure responses**
   - inactive account, missing assignment, and revoked assignment can all become generic invalid-token responses.

5. **Legacy token compatibility**
   - legacy access tokens are accepted only until `JWT_LEGACY_TOKENS_UNTIL`, but token cutoff and migration behavior require explicit operational ownership.

6. **Log and transport audit risk**
   - access tokens and service secrets must never be logged or returned.
   - no repository review establishes that all upstream middleware/loggers exclude authorization headers.

7. **Google login token/identity handling**
   - Google login receives identity fields in the body and performs a broad fallback, making server-side Google verification critical. The inspected code does not show Google ID verification in this route.

### P2

1. **No explicit module/customer actor dimension**
   - `customer` is a cross-module actor, not hotel/customer or cab/customer. This is consistent today, but module labels need not be stored globally unless separately required.

2. **Role model permits arbitrary Mixed permissions**
   - role permissions must remain separate from actors and must not be auto-granted to Captain assignments.

3. **V2 requestId is validated but not used for idempotency**
   - V2 token validation is stateless and `requestId` does not add replay protection.

### P3

1. **Customer profile response wrapper**
   - exact shared-package success wrapper should be documented in integration tests.

2. **No tests for all future actor types**
   - assignment model currently rejects actor types outside customer/captain.

## I. Exact Implementation Order

1. Define canonical global identity identifiers and duplicate-resolution rules.
2. Add/create a transactional internal Captain registration API.
3. Add request-idempotency and append-only registration audit records.
4. Implement Cab operational application/lifecycle state outside `User`.
5. Add Main Backend admin approval and activation APIs.
6. Make existing Cab grant endpoint consume approved activation state or deprecate it.
7. Add Captain reactivation and suspension APIs with Main Backend authorization.
8. Add tests for create/reuse, concurrent requests, inactive users, missing approval, and duplicate application references.
9. Add explicit actor-aware middleware for future service-provider actors.
10. Add integration documentation and contract tests for all existing internal endpoints.

## J. Required Changes by File Path

### Audit-only no changes required now

No source file is changed by this audit.

### Recommended future implementation files

- [src/modules/user/user.model.js](/D:/DESTINOWAY/destinoway-backend/src/modules/user/user.model.js)
  - only if Captain-specific or lifecycle fields are found necessary; prefer no Captain profile fields
- [src/modules/user/userActorAssignment.model.js](/D:/DESTINOWAY/destinoway-backend/src/modules/user/userActorAssignment.model.js)
  - add only future actor types and approval metadata if explicitly designed
- [src/modules/user/userActorAssignment.service.js](/D:/DESTINOWAY/destinoway-backend/src/modules/user/userActorAssignment.service.js)
  - split identity creation from actor activation
  - require approval context
- [src/modules/internalActors/internalActors.controller.js](/D:/DESTINOWAY/destinoway-backend/src/modules/internalActors/internalActors.controller.js)
  - replace direct service-as-admin semantics for activation if approval workflow is added
- [src/modules/internalActors/internalActors.routes.js](/D:/DESTINOWAY/destinoway-backend/src/modules/internalActors/internalActors.routes.js)
  - add authenticated admin approval and activation routes
- [src/middleware/cabServiceAuth.middleware.js](/D:/DESTINOWAY/destinoway-backend/src/middleware/cabServiceAuth.middleware.js)
  - retain Cab service authentication for trusted requests
- [src/middleware/auth.middleware.js](/D:/DESTINOWAY/destinoway-backend/src/middleware/auth.middleware.js)
  - use for Main Backend admin approval authorization
- [src/middleware/checkPermission.js](/D:/DESTINOWAY/destinoway-backend/src/middleware/checkPermission.js)
  - enforce `captain.approve`, `captain.activate`, and reactivation permissions
- [src/modules/internalAuth/internalAuth.service.js](/D:/DESTINOWAY/destinoway-backend/src/modules/internalAuth/internalAuth.service.js)
  - preserve live account/actor checks; potentially add machine-readable status distinctions
- [src/modules/internalAuth/internalAuthV2.controller.js](/D:/DESTINOWAY/destinoway-backend/src/modules/internalAuth/internalAuthV2.controller.js)
  - preserve V2 contract or add versioned lifecycle fields
- [src/modules/auth/customer-auth/auth.service.js](/D:/DESTINOWAY/destinoway-backend/src/modules/auth/customer-auth/auth.service.js)
  - extract canonical identity find/create logic for reuse by internal registration
- [src/modules/user/userActorAssignmentAudit.model.js](/D:/DESTINOWAY/destinoway-backend/src/modules/user/userActorAssignmentAudit.model.js)
  - add approval/registration event types only after a versioned design

### Recommended new files

- `src/modules/internalIdentity/`
  - Captain registration DTO, controller, service, routes, and audit integration
- `src/modules/internalActors/captainApproval/`
  - admin approval and activation lifecycle
- `test/internal-captain-registration.test.js`
  - duplicate, concurrent, existing identity, no-activation, and idempotency tests
- `test/captain-approval-lifecycle.test.js`
  - admin authorization and lifecycle transition tests

## K. Backward Compatibility Risks

1. **Existing JWT format**
   - Legacy token support is configured and can continue until cutoff. V2 validation still resolves the current User and actor assignment.

2. **Existing customer internal endpoints**
   - V1 validate/profile endpoints must remain available for Cab and other modules while V2 is adopted.

3. **Existing Captain grant/revoke contract**
   - Current Cab integration may already depend on HTTP 201/200 replay behavior and machine codes.
   - Alterations should version or add a compatibility adapter, not change existing responses silently.

4. **OperationKey and grantReference semantics**
   - Removing or changing reference uniqueness may break audit replay and duplicate prevention.

5. **Mongo transaction assumptions**
   - transaction failure currently fails closed. Deployment must be on a transaction-capable topology or registration must use a designed compensating workflow.

6. **Global User duplicates**
   - adding strict canonical identity resolution must account for existing email/mobile/google merges.

7. **Customer actor assignment**
   - existing users without a customer assignment may fail protected routes or token validation until assignment backfill is designed.

8. **Role and permission data**
   - adding a Captain actor must not alter `User.role`, role-based admin middleware, or staff login behavior.

## Overall Implementation Recommendation

Proceed with the existing dual-model architecture, but do not implement Captain creation or approval by direct database writes.

The implementation sequence should be:

1. canonical global identity registration API
2. no automatic Captain activation
3. Cab operational lifecycle
4. Main Backend approval
5. Main Backend activation
6. Cab token validation
7. suspension/reactivation
