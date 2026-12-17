# DestinoWay native app: API guide

Import both files from `docs/postman/` into Postman for every request, sample body and error example.
Base URL: `https://api-dev.destinoway.com/api/v1`

## Errors

Every failed request returns JSON in this shape:

```json
{
  "success": false,
  "code": "INVALID_ACCESS_TOKEN",
  "message": "Invalid or expired token",
  "userMessage": "Your session has expired. Please sign in again.",
  "error": { "statusCode": 401 },
  "requestId": "8e9c78a9-bc5d-4313-bbe9-785a9ee12b1b"
}
```

Show `userMessage` to the customer. Use the HTTP status and `code` in app logic, never the text.
Include `requestId` when reporting a problem; it is in the server logs.

| Status | Meaning | What the app does |
| --- | --- | --- |
| 400, 422 | Missing or invalid details | Show `userMessage` near the form |
| 401 `INVALID_ACCESS_TOKEN` | Access token missing or expired | Refresh once, then repeat the request |
| 401 `INVALID_REFRESH_TOKEN` | Session ended | Clear tokens and open sign-in |
| 403 | Account inactive or not allowed | Show `userMessage`, offer support |
| 404 | Item not found | Show an empty state |
| 404 `GLOBAL_USER_NOT_FOUND` | Account no longer exists | Clear tokens and open sign-in |
| 409 | Data changed, or already exists | Reload the item, then let the customer try again |
| 413 | File too large | Ask for a smaller file |
| 429 | Too many attempts | Disable the button and ask the customer to wait |
| 500 | Our error | Show `userMessage` with a retry button |
| 502, 503, 504 | Partner or service unavailable | Same as 500 |

Payments are the exception: after any error in *Verify payment*, or if the connection drops, call
*Payment status*. Never start a second payment automatically.

Some supplier problems arrive as HTTP 200 with a `status` field and a `userMessage`
(hotel search, and bookings after payment). Show that `userMessage` too.

## Sign-in and tokens

1. Store both tokens in Keychain (iOS) or Keystore-backed storage (Android).
2. Send `Authorization: Bearer <accessToken>` and `currency: INR` with each request.
3. Run only one refresh at a time. Other requests wait for it. Each refresh returns a new refresh
   token, and using an old one again ends the session.
4. On sign-out, call `DELETE /notifications/devices/:id` first, then `POST /customer/auth/logout`.

## Push notifications

1. After sign-in, ask for notification permission and send the FCM token to `POST /notifications/devices`.
   Keep the returned `data.id` for sign-out. Register again when Firebase changes the token.
2. The same messages are saved in `GET /notifications`, so the inbox works without push permission.
3. Open a screen from the push `data`:

| `data.type` | Other fields | Screen |
| --- | --- | --- |
| `medicine_request` | `requestCode`, `status` | Medicine order |
| `hotel_booking_confirmed`, `hotel_booking_cancelled` | `bookingRefNo` | Hotel booking |
| `bus_booking_confirmed`, `bus_cancellation_requested` | `bookingRefNo` | Bus booking |
| `admin_notification` | none | Notifications |

Medicine messages are sent when a request is received and when the pharmacy team changes it to
awaiting customer, on hold, confirmed, preparing, dispatched, delivered, cancelled or rejected.
They never name the medicine, because they appear on the lock screen.

### Server setup

Push needs a Firebase service account on the server (`GOOGLE_APPLICATION_CREDENTIALS` pointing to the
JSON file). Without it, notifications are saved in the inbox but no push is sent. For iOS, the APNs key
must also be uploaded in Firebase. Never commit either key.

Google sign-in needs the Android and iOS client IDs added to the server's `GOOGLE_CLIENT_ID`,
separated by commas.

## Not available in the API yet

| Item | Why the app needs it |
| --- | --- |
| Delete account | App Store and Google Play require it for apps with accounts |
| Sign in with Apple | The App Store generally expects it, or an equivalent, when Google sign-in is offered |
| App version check | To ask customers on an old version to update |
| OTP send limit per phone, email and IP | To stop SMS and email abuse. Wrong codes are limited, sending is not |
| Contact, grievance and support ticket forms | Their endpoints are not active |
| Notification preferences | To let customers turn off promotional pushes |
