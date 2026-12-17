import ApiError from "../utils/response/ApiError.js";
import { errorHandler as sharedErrorHandler } from "@destinoway/shared";

// Every failed /api/v1 response has the same shape, for the website and the apps:
//   { success: false, code, message, userMessage, error: { statusCode }, requestId }
// `code` is for program logic, `userMessage` is the text to show to the customer
// and `message` helps developers. Service-to-service and webhook responses have
// their own contracts and are left alone.

const isAppApi = (path) =>
  /^\/api\/v1(?:\/|$)/i.test(path) && !/^\/api\/v1\/internal\/|\/webhooks\//i.test(path);

const DEFAULTS = {
  400: ["INVALID_REQUEST", "Some details are missing or not valid. Please check them and try again."],
  401: ["UNAUTHORIZED", "Please sign in to continue."],
  403: ["FORBIDDEN", "You don't have access to this. Please contact support if you need help."],
  404: ["NOT_FOUND", "We couldn't find what you were looking for."],
  409: ["CONFLICT", "This was already updated. Please refresh and try again."],
  413: ["PAYLOAD_TOO_LARGE", "This file or request is too large. Please choose a smaller one."],
  415: ["UNSUPPORTED_MEDIA_TYPE", "This file type is not supported."],
  422: ["INVALID_REQUEST", "Some details are missing or not valid. Please check them and try again."],
  429: ["TOO_MANY_REQUESTS", "Too many attempts. Please wait a few minutes and try again."],
  500: ["SERVER_ERROR", "Something went wrong on our side. Please try again in a few minutes."],
  502: ["UPSTREAM_ERROR", "One of our partners is not responding right now. Please try again in a few minutes."],
  503: ["SERVICE_UNAVAILABLE", "This service is temporarily unavailable. Please try again in a few minutes."],
  504: ["UPSTREAM_TIMEOUT", "This is taking longer than usual. Please try again in a few minutes."],
};

const AUTH_STATUSES = [401, 403, 429];

// [request path, status, null for any 5xx or "failed" for anything except sign-in
// and rate limit errors, code, userMessage]. First match wins.
const BY_PATH = [
  [/\/customer\/auth\/(?:refresh|logout)\/?$/i, 401, "INVALID_REFRESH_TOKEN", "Your session has expired. Please sign in again."],
  [/\/customer\/auth\/refresh\/?$/i, 403, "SESSION_NOT_ALLOWED", "Your account can't be used right now. Please contact support."],
  [/\/customer\/auth\/refresh\/?$/i, 409, "REFRESH_IN_PROGRESS", "Your session was just updated. Please try again."],
  [/\/customer\/auth\/(?:otp|email)\/send\/?$/i, null, null, "We couldn't send the code right now. Please try again in a few minutes."],
  [/\/customer\/(?:auth\/(?:otp|email)|profile\/(?:email|mobile))\/verify\/?$/i, null, null, "We couldn't check the code right now. Please try again in a few minutes."],
  // A customer who may already have paid must never be told to simply try again.
  [/\/(?:hotel-payments|bus\/payments\/[^/]+)\/(?:verify|reconcile)\/?$/i, "failed", null, "We couldn't confirm your payment yet. If money was deducted, please don't pay again. Check your booking status in a few minutes."],
  [/\/bus\/payments\/[^/]+\/cancel\/?$|\/cancel-booking\//i, null, null, "We couldn't confirm your cancellation. Please check your booking status before trying again."],
  [/\/(?:hotel-payments\/bookings|bus\/payments)\/[^/]+\/order\/?$/i, null, null, "We couldn't start the payment. Please check your booking status before trying again."],
];

// [technical message, code, userMessage]
const BY_MESSAGE = [
  [/^No token provided$/i, null, "Please sign in to continue."],
  [/^Invalid or expired token$|^Invalid token payload$/i, null, "Your session has expired. Please sign in again."],
  [/^User not found$/i, null, "We couldn't find your account. Please sign in again."],
  [/^Account (?:is )?deactivated$/i, "GLOBAL_ACCOUNT_INACTIVE", "Your account is deactivated. Please contact support."],
  [/actor assignment is/i, null, "Your account doesn't have customer access. Please contact support."],
  [/^Invalid (?:or expired )?OTP$/i, "INVALID_OTP", "This code is not correct or has expired. Please check it or request a new one."],
  [/^OTP (?:not found or )?expired/i, "OTP_EXPIRED", "This code has expired. Please request a new one."],
  [/^Invalid mobile|\bmobile(?: number|CountryCode)\b.*\b(?:length|digits|valid|required)|^mobileCountryCode/i, null, "Please enter a valid mobile number."],
  [/^from and to must be different/i, null, "Please choose two different cities."],
  [/^from and to must/i, null, "Please choose where you are travelling from and to."],
  [/^onward must|^journeyDate must|^Hotel dates must/i, null, "Please choose a valid date."],
  [/^Invalid or expired Google token$|^Google ID token is required$/i, "INVALID_GOOGLE_TOKEN", "We couldn't sign you in with Google. Please try again."],
];

const IDENTIFIER = /[a-z][A-Z]|[{}<>"_`]/;
const TECHNICAL_WORD =
  /\b(?:tui|buid|duid|fid|fcm|firebase|akbar|supplier|twilio|stripe|cursor|payload|boolean|array|string|integer|object|objectid|json|limit|offset|regex|yyyy)\b/i;
const PRODUCT_NAMES = /WhatsApp|DestinoWay/g;

const isReadable = (message) => {
  const plain = message.replace(PRODUCT_NAMES, "");
  return !IDENTIFIER.test(plain) && !TECHNICAL_WORD.test(plain);
};

const asText = (value) => (typeof value === "string" ? value.trim() : "");

const describe = (status, path, message) => {
  const [defaultCode, defaultText] = DEFAULTS[status] ?? DEFAULTS[status >= 500 ? 500 : 400];
  const applies = (only) => {
    if (only === null) return status >= 500;
    return only === "failed" ? !AUTH_STATUSES.includes(status) : only === status;
  };
  const byPath = BY_PATH.find(([pattern, only]) => applies(only) && pattern.test(path));
  if (byPath) return { code: byPath[2] ?? defaultCode, text: byPath[3] };
  if (status >= 500) return { code: defaultCode, text: defaultText };

  const byMessage = BY_MESSAGE.find(([pattern]) => pattern.test(message));
  if (byMessage) return { code: byMessage[1] ?? defaultCode, text: byMessage[2] };
  return { code: defaultCode, text: message && isReadable(message) ? message : defaultText };
};

const logServerError = (req, res, status, message) => {
  const error = res.locals.apiError;
  // The route pattern is logged instead of the URL, which can contain booking IDs.
  console.error(JSON.stringify({
    event: "api_error",
    requestId: res.getHeader("X-Request-Id") ?? null,
    method: req.method,
    route: req.route ? `${req.baseUrl}${req.route.path}` : null,
    status,
    message: message.slice(0, 500),
    ...(error?.stack && { stack: error.stack.slice(0, 2000) }),
  }));
};

// Install before the routes.
export const apiErrorResponses = (req, res, next) => {
  const path = req.path;
  if (!isAppApi(path)) return next();

  const sendJson = res.json;
  res.json = function json(body) {
    const status = res.statusCode;
    if (status < 400 || body === null || typeof body !== "object" || Array.isArray(body)) {
      return sendJson.call(this, body);
    }

    const message = asText(body.message);
    const { code, text } = describe(status, path, message);
    const userMessage = asText(body.userMessage) || text;
    const { details, ...error } = body.error && typeof body.error === "object" ? body.error : {};
    const isServerError = status >= 500;
    // The dashboard still shows its staff the original reason.
    const isStaff = Boolean(req.user) && req.user.type !== "customer";
    const showInternals = !isServerError || isStaff;
    if (isServerError) logServerError(req, res, status, message);

    return sendJson.call(this, {
      ...body,
      success: false,
      code: asText(body.code) || code,
      message: (showInternals && message) || userMessage,
      userMessage,
      error: { ...error, statusCode: status, ...(details && showInternals && { details }) },
      requestId: res.getHeader("X-Request-Id") ?? null,
    });
  };
  next();
};

// Express 5 leaves req.body undefined when nothing was sent. Without this, a
// request with no body ends as a 500 instead of a validation error.
export const defaultRequestBody = (req, res, next) => {
  if (req.body === undefined && isAppApi(req.path)) req.body = {};
  next();
};

export const apiNotFound = (req, res, next) =>
  isAppApi(req.path) ? next(Object.assign(new ApiError(404, "This feature is not available right now."), { code: "ROUTE_NOT_FOUND" })) : next();

const known = (status, message, code, userMessage, details) => ({ status, message, code, userMessage, details });

const classify = (err) => {
  if (err.type === "entity.parse.failed") return known(400, "Request body is not valid JSON", "INVALID_JSON", DEFAULTS[400][1]);
  if (err.type === "entity.too.large") return known(413, "Request body is too large");
  if (err.name === "MulterError") {
    return err.code === "LIMIT_FILE_SIZE"
      ? known(413, "File is too large")
      : known(400, "File upload is not valid", "INVALID_FILE", "We couldn't read this file. Please choose another one.");
  }
  if (err.name === "CastError") return known(400, "Invalid ID format", "INVALID_ID", DEFAULTS[400][1]);
  if (err.name === "ValidationError" && err.errors) {
    return known(400, "Validation failed", "VALIDATION_ERROR", DEFAULTS[400][1], { fields: Object.keys(err.errors) });
  }
  if (err.code === 11000) {
    const field = Object.keys(err.keyValue ?? {})[0] ?? "Record";
    return known(409, `${field} already exists`, "ALREADY_EXISTS", "This is already in use. Please try a different one.");
  }
  // Razorpay and Stripe errors carry the status of their own API. Their 401 means
  // our keys are wrong, and would sign the customer out if it were passed on.
  if (/^Stripe/.test(err.type) || (err.statusCode && !(err instanceof Error))) {
    return known(502, err.message ?? err.error?.description ?? "Partner request failed");
  }
  if (err.statusCode) return null;
  // Not the customer's fault and not a bug in this API: a partner or the database.
  if (err.isAxiosError) return known(["ECONNABORTED", "ETIMEDOUT"].includes(err.code) ? 504 : 502, err.message);
  if (/^Mongo(?:ose)?(?:ServerSelection|Network|NotConnected)/.test(err.name) || /buffering timed out/.test(err.message)) return known(503, err.message);
  return null;
};

// Install after the routes.
export const apiErrorHandler = (err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (!isAppApi(req.path)) return sharedErrorHandler(err, req, res, next);

  const result = classify(err) ?? known(err.statusCode ?? 500, err.message, null, null, err.details);
  const status = result.status >= 400 && result.status <= 599 ? result.status : 500;
  const code = result.code ?? (typeof err.code === "string" && err.statusCode ? err.code : null);
  res.locals.apiError = err;
  return res.status(status).json({
    success: false,
    ...(code && { code }),
    message: result.message,
    userMessage: err.userMessage ?? result.userMessage,
    error: { statusCode: status, ...(result.details && { details: result.details }) },
  });
};
