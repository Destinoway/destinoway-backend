import { AsyncLocalStorage } from "node:async_hooks";
import { constants } from "node:fs";
import { appendFile, mkdir, open } from "node:fs/promises";
import path from "node:path";

const certificationCapture = new AsyncLocalStorage();
const certificationPaymentOrders = new Map();

export const captureBusCertificationRequest = (req, _res, next) => {
  const id = process.env.AKBAR_BUS_CERTIFICATION_CAPTURE_ID;
  const expiresAt = Date.parse(process.env.AKBAR_BUS_CERTIFICATION_CAPTURE_UNTIL ?? "");
  if (
    process.env.NODE_ENV === "production" ||
    !/^[a-f0-9]{32}$/.test(id ?? "") ||
    !(expiresAt > Date.now()) ||
    !req.get("user-agent")?.endsWith(` AkbarCert/${id}`)
  ) {
    return next();
  }

  return certificationCapture.run({ id, expiresAt }, next);
};

export const hasPrivateBusCertificationCapture = () =>
  (certificationCapture.getStore()?.expiresAt ?? 0) > Date.now();

export const registerBusCertificationPaymentOrder = (orderId) => {
  if (hasPrivateBusCertificationCapture()) {
    certificationPaymentOrders.set(orderId, certificationCapture.getStore());
  }
};

export const runWithBusCertificationPaymentOrder = (orderId, callback) => {
  const capture = certificationPaymentOrders.get(orderId);
  if (!capture || capture.expiresAt <= Date.now()) return callback();
  return certificationCapture.run(capture, callback);
};

const appendCertificationPayload = async (event, details, metadata) => {
  if (!["request", "response", "error"].includes(event) ||
      !hasPrivateBusCertificationCapture()) return;

  const { id } = certificationCapture.getStore();
  const directory = path.resolve("logs/akbar-certification-private");
  // The supplier sample contains payloads. Keep HTTP authorization and cookies out.
  const { headers, ...payload } = details;
  try {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const file = await open(
      path.join(directory, `${id}.jsonl`),
      constants.O_APPEND | constants.O_CREAT | constants.O_WRONLY | (constants.O_NOFOLLOW ?? 0),
      0o600,
    );
    try {
      const stats = await file.stat();
      if (!stats.isFile() || (process.platform !== "win32" && (stats.mode & 0o077))) {
        throw new Error("Capture file must be private");
      }
      await file.appendFile(`${JSON.stringify({ ...payload, ...metadata })}\n`, "utf8");
    } finally {
      await file.close();
    }
  } catch {
    console.error("[akbar_bus] Could not write private certification payload");
  }
};

const SENSITIVE_FIELD =
  /(authorization|cookie|password|secret|token|key|signature|credential|client.?id|merchant.?id)/i;
const PRIVATE_PAYLOAD_FIELD =
  /(?:contact|email|phone|mobile|passport|aadhaar|document|firstname|lastname|middlename|fullname|guestname|passengername|travell?ername|username|nameonid|gstholdername|gstregdaddress|birth|redirecturl|postdata)|^(?:name|age|dob|card|cvv|vpa|address|lanip|wanip|agentcode|admincustidentifier)$/i;

const redact = (value, field = "") => {
  if (["hasToken", "hasClientId"].includes(field) && typeof value === "boolean") {
    return value;
  }
  if (SENSITIVE_FIELD.test(field) || PRIVATE_PAYLOAD_FIELD.test(field)) {
    return { redacted: true, present: value != null && value !== "" };
  }
  if (Array.isArray(value)) return value.map((item) => redact(item));
  if (value && typeof value === "object") {
    const plain = typeof value.toJSON === "function" ? value.toJSON() : value;
    return Object.fromEntries(
      Object.entries(plain).map(([key, child]) => [key, redact(child, key)]),
    );
  }
  return value;
};

// Logging failures must never prevent obtaining or using a supplier session.
export const logBusEvent = async (event, details = {}, {
  operation = "bus_signature",
  mirrorToConsole = true,
} = {}) => {
  try {
    const metadata = {
      timestamp: new Date().toISOString(),
      source: "supplier_api",
      module: "bus",
      supplier: "AKBAR",
      operation,
      event,
    };
    await appendCertificationPayload(event, details, metadata);

    const masked = redact(details);
    if (typeof details.response === "string") masked.response = { redacted: true };
    const line = JSON.stringify({ ...masked, ...metadata });
    const logFile = path.resolve(
      process.env.AKBAR_BUS_API_LOG_FILE || "logs/akbar-bus-api-exchanges.jsonl",
    );
    try {
      await mkdir(path.dirname(logFile), { recursive: true });
      await appendFile(logFile, `${line}\n`, { encoding: "utf8", mode: 0o600 });
    } catch {
      console.error("[akbar_bus] Could not append bus API exchange log");
    }
    if (mirrorToConsole) console.info(line);
  } catch {
    // Do not expose the original event (it may contain credentials).
    console.error("[akbar_bus] Could not serialize bus API event");
  }
};
