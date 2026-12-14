# Internal token validation

`POST /api/v1/internal/auth/validate-token` requires `x-internal-service-token` and a JSON body containing `accessToken`. It returns the global customer ID and type only when the Express-issued access JWT is valid, unexpired, and belongs to an active customer.

Generate a distinct 32-byte high-entropy internal credential (for example, `openssl rand -hex 32`). The value must be 64 hexadecimal characters. Provision the same value independently as `INTERNAL_SERVICE_TOKEN` in the Express deployment and the trusted caller's secret store. Keep it out of source control, logs, client applications, and the JWT signing secret configuration. Cab receives this internal credential only; it must never receive `JWT_SECRET`. Use TLS for calls to the endpoint and rotate the internal credential through the two deployment secret stores.
