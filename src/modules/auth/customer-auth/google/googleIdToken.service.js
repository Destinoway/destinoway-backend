import { OAuth2Client } from "google-auth-library";

export class GoogleAuthError extends Error {
  constructor(message, statusCode) {
    super(message);
    this.name = "GoogleAuthError";
    this.statusCode = statusCode;
  }
}

// One long-lived client, so Google's signing certificates stay cached.
const defaultClient = new OAuth2Client();

// Comma separated, so native apps with their own client IDs can be added later.
const readAllowedClientIds = () =>
  (process.env.GOOGLE_CLIENT_ID || "")
    .split(",")
    .map((clientId) => clientId.trim())
    .filter(Boolean);

/**
 * Verifies a Google ID token and returns the identity it proves. This is the
 * only trusted source of a Google user's email and googleId: never read them
 * from the request body.
 */
export const verifyGoogleIdToken = async (idToken, client = defaultClient) => {
  if (typeof idToken !== "string" || !idToken.trim()) {
    throw new GoogleAuthError("Google ID token is required", 400);
  }

  const audience = readAllowedClientIds();
  // An empty audience would make the library skip the audience check.
  if (!audience.length) {
    console.error("Google login is unavailable: GOOGLE_CLIENT_ID is not set.");
    throw new GoogleAuthError("Google login is not configured", 503);
  }

  // Fetched separately so that a network failure is not reported as a bad token.
  try {
    await client.getFederatedSignonCertsAsync();
  } catch {
    console.error("Google signing certificates could not be fetched.");
    throw new GoogleAuthError("Google login is temporarily unavailable", 503);
  }

  let payload;
  try {
    const ticket = await client.verifyIdToken({
      idToken: idToken.trim(),
      audience,
    });
    payload = ticket.getPayload();
  } catch {
    // The library's error messages contain the token, so they are not logged.
    throw new GoogleAuthError("Invalid or expired Google token", 401);
  }

  if (!payload?.sub || !payload.email || payload.email_verified !== true) {
    throw new GoogleAuthError("Google account email is not verified", 401);
  }

  return {
    googleId: payload.sub,
    email: payload.email.toLowerCase().trim(),
    name: payload.name,
    avatar: payload.picture,
  };
};
