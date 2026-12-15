import axios from "axios";
import { randomUUID } from "node:crypto";
import { timeSupplierCall } from "../../../../utils/apiTiming.js";
import { hasPrivateBusCertificationCapture, logBusEvent } from "../../utils/busLogger.js";
import {
  clearAkbarBusSession,
  getAkbarBusSession,
} from "./akbarBus.auth.js";

// =========================================================
// AKBAR BUS HTTP CLIENT
//
// Every bus API call goes through akbarBusPost():
//   - gets Token + ClientID (cached)
//   - sends Bearer token
//   - on 401/403: gets a fresh token and retries ONCE
//   - converts errors into one clean error format
// =========================================================

const DEFAULT_TIMEOUT_MS = 30000;

const AUTH_ERROR_STATUSES = [401, 403];

// Also prints the masked request/response in the console (pm2 logs).
const shouldLogExchangesToConsole = () =>
  process.env.AKBAR_BUS_LOG_EXCHANGES_TO_CONSOLE === "true";

// TEMP-SUPPLIER-MEETING: prints complete, UNMASKED supplier payloads (passenger
// details included) to the console. Remove after the meeting; never ship to main.
const logFullExchange = (type, path, payload) => {
  console.log(
    `\n===== AKBAR BUS ${type} ${path} ${new Date().toISOString()} =====\n` +
      JSON.stringify(payload, null, 2),
  );
};

const toBusError = (error, path) => {
  const status = error.response?.status;
  logFullExchange("ERROR", path, { status: status ?? null, code: error.code ?? null, body: error.response?.data ?? null }); // TEMP-SUPPLIER-MEETING

  const busError = new Error(
    error.code === "ECONNABORTED"
      ? `AKBAR bus API timed out: ${path}`
      : `AKBAR bus API failed: ${path}${status ? ` (HTTP ${status})` : ""}`,
  );

  // 502/504 = problem on supplier side, not the user's request.
  busError.statusCode = error.code === "ECONNABORTED" ? 504 : 502;
  busError.supplierStatus = status || null;
  busError.supplierResponse = error.response?.data || null;

  return busError;
};

/**
 * POST to an AKBAR bus API.
 *
 * @param {string} path  e.g. "/api/bus/getbusstations"
 * @param {(session) => object} buildBody
 *        Gets { token, clientId, ... } and returns the request body.
 *        A function, so the retry can rebuild the body with the new ClientID.
 * @param {{ timeout?: number }} options
 * @returns response data from AKBAR
 */
export const akbarBusPost = async (path, buildBody, options = {}) => {
  // Trim spaces/quotes and trailing "/" so we never build "//api/...".
  const baseUrl = String(process.env.AKBAR_BUS_API_URL || "")
    .trim()
    .replace(/^["']|["']$/g, "")
    .replace(/\/+$/, "");

  const url = `${baseUrl}${path}`;
  const timeout = options.timeout || DEFAULT_TIMEOUT_MS;

  const send = async (session) => {
    const body = buildBody(session);
    logFullExchange("REQUEST", path, body); // TEMP-SUPPLIER-MEETING
    const execute = () => timeSupplierCall(
      { supplier: "AKBAR", operation: path, method: "POST" },
      () => axios.post(url, body, {
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.token}`,
        },
        timeout,
      }),
    );
    const response = process.env.AKBAR_BUS_CAPTURE_EXCHANGES === "true" ||
      shouldLogExchangesToConsole() ||
      hasPrivateBusCertificationCapture()
      ? await captureExchange(path, body, execute)
      : await execute();

    logFullExchange("RESPONSE", path, { status: response.status, body: response.data }); // TEMP-SUPPLIER-MEETING
    return response.data;
  };

  let session = await getAkbarBusSession();

  try {
    return await send(session);
  } catch (error) {
    const status = error.response?.status;

    if (!AUTH_ERROR_STATUSES.includes(status)) {
      throw toBusError(error, path);
    }

    // Token rejected: drop it, get a new one, retry once.
    console.warn(`AKBAR BUS ${path}: HTTP ${status}, refreshing token`);

    await clearAkbarBusSession();
    session = await getAkbarBusSession({ forceRefresh: true });

    try {
      return await send(session);
    } catch (retryError) {
      throw toBusError(retryError, path);
    }
  }
};

const captureExchange = async (path, body, execute) => {
  const context = { exchangeId: randomUUID(), method: "POST", endpoint: path };
  const log = (event, details) => logBusEvent(event, { ...context, ...details }, {
    operation: path,
    mirrorToConsole: shouldLogExchangesToConsole(),
  });

  await log("request", { request: { body } });
  try {
    const response = await execute();
    await log("response", {
      status: response.status,
      response: response.data ?? null,
    });
    return response;
  } catch (error) {
    await log("error", {
      status: error.response?.status ?? null,
      errorCode: error.code ?? null,
      response: error.response?.data ?? null,
    });
    throw error;
  }
};
