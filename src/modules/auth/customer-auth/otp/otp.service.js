

import { parseMobileNumber } from "../../../../utils/mobileNumber.js";
import {
  checkTwilioVerification,
  startTwilioVerification,
} from "./twilioVerify.service.js";
import { randomBytes, createHash } from "node:crypto";
import MobileVerificationProof from "../../../internalIdentity/mobileVerificationProof.model.js";
import { protectOtpVerification } from "./otpVerificationAbuseProtection.js";

const DEV_TEST_OTP_CODE = "998371";

const getDevTestOtpConfig = () => {
  if (process.env.DEV_TEST_OTP_ENABLED?.trim().toLowerCase() !== "true") {
    return null;
  }

  if (process.env.APP_ENV?.trim().toUpperCase() !== "DEV") {
    const error = new Error(
      "DEV test OTP can only be enabled when APP_ENV is DEV.",
    );
    error.statusCode = 503;
    throw error;
  }

  const code = process.env.DEV_TEST_OTP_CODE?.trim();
  const allowedMobiles = process.env.DEV_TEST_OTP_ALLOWED_MOBILES
    ?.split(",")
    .map((mobile) => mobile.trim());

  if (
    code !== DEV_TEST_OTP_CODE ||
    !allowedMobiles?.length ||
    allowedMobiles.some((mobile) => !/^\+[1-9]\d{7,14}$/.test(mobile))
  ) {
    const error = new Error("DEV test OTP configuration is invalid.");
    error.statusCode = 503;
    throw error;
  }

  return { code, allowedMobiles };
};

export const sendOTPService = async (mobile, countryCode) => {
  const phone = parseMobileNumber(mobile, countryCode);

  return startTwilioVerification(phone.mobile, phone.mobileCountryCode);
};

export const verifyOTPService = async (
  mobile,
  otp,
  countryCode,
  clientIp,
  verificationProtection = protectOtpVerification,
) => {
  const phone = parseMobileNumber(mobile, countryCode);
  const devTestOtpConfig = getDevTestOtpConfig();
  const normalizedMobile = `${phone.mobileCountryCode}${phone.mobile}`;
  const mockCandidate = Boolean(
    devTestOtpConfig &&
      devTestOtpConfig.allowedMobiles.includes(normalizedMobile) &&
      String(otp) === devTestOtpConfig.code,
  );

  return verificationProtection({
    mobile: normalizedMobile,
    clientIp,
    mockCandidate,
    verify: () =>
      checkTwilioVerification(
        phone.mobile,
        String(otp),
        phone.mobileCountryCode,
      ),
  });
};

export const verifyOTPForRequest = (
  req,
  mobile,
  otp,
  countryCode,
  verificationProtection,
) =>
  verifyOTPService(
    mobile,
    otp,
    countryCode,
    req.ip,
    verificationProtection,
  );

export const issueCaptainRegistrationMobileProof = async (
  mobile,
  countryCode,
) => {
  const phone = parseMobileNumber(mobile, countryCode);
  const proof = randomBytes(32).toString("hex");
  const proofHash = createHash("sha256").update(proof).digest("hex");
  const mobileHash = createHash("sha256")
    .update(`${phone.mobileCountryCode}${phone.mobile}`)
    .digest("hex");

  await MobileVerificationProof.create({
    proofHash,
    mobileHash,
    mobileCountryCode: phone.mobileCountryCode,
    expiresAt: new Date(Date.now() + 10 * 60 * 1000),
  });

  return {
    mobileVerificationProof: proof,
    expiresInSeconds: 10 * 60,
  };
};

export const verifyCaptainRegistrationMobile = async (
  mobile,
  otp,
  countryCode,
  clientIp,
  verificationProtection = protectOtpVerification,
) => {
  await verifyOTPService(
    mobile,
    otp,
    countryCode,
    clientIp,
    verificationProtection,
  );
  return issueCaptainRegistrationMobileProof(mobile, countryCode);
};
