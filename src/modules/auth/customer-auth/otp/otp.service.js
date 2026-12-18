

import {
  assertMobileCountryMatches,
  parseMobileNumber,
} from "../../../../utils/mobileNumber.js";
import User from "../../../user/user.model.js";
import { ensureCustomerAssignment } from "../../../user/userActorAssignment.service.js";
import {
  checkTwilioVerification,
  startTwilioVerification,
} from "./twilioVerify.service.js";
import { randomBytes, createHash } from "node:crypto";
import MobileVerificationProof from "../../../internalIdentity/mobileVerificationProof.model.js";
import { protectOtpVerification } from "./otpVerificationAbuseProtection.js";

const DEV_TEST_OTP_CODE = "123456";
const CAPTAIN_REGISTRATION_MOBILE_PROOF_TTL_SECONDS = 60 * 60;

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

  return { code: DEV_TEST_OTP_CODE };
};

export const sendOTPService = async (mobile, countryCode) => {
  const phone = parseMobileNumber(mobile, countryCode);
  const devTestOtpConfig = getDevTestOtpConfig();

  if (devTestOtpConfig) {
    return { status: "pending" };
  }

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
  const mockCandidate = Boolean(
    devTestOtpConfig && String(otp) === devTestOtpConfig.code,
  );

  return verificationProtection({
    mobile: `${phone.mobileCountryCode}${phone.mobile}`,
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
    expiresAt: new Date(
      Date.now() + CAPTAIN_REGISTRATION_MOBILE_PROOF_TTL_SECONDS * 1000,
    ),
  });

  return {
    mobileVerificationProof: proof,
    expiresInSeconds: CAPTAIN_REGISTRATION_MOBILE_PROOF_TTL_SECONDS,
  };
};

// Resolve (or create) the global identity for an OTP-verified Captain mobile so a
// customer session is valid. Captain actor access remains a separate later grant.
export const findOrCreateCaptainUser = async (mobile, countryCode) => {
  const phone = parseMobileNumber(mobile, countryCode);
  const loadUser = () => User.findOne({ mobile: phone.mobile });

  let user = await loadUser();
  let created = false;
  if (!user) {
    try {
      user = await User.create({
        mobile: phone.mobile,
        mobileCountryCode: phone.mobileCountryCode,
        type: "customer",
        providers: [],
        isActive: true,
        isEmailVerified: false,
        isMobileVerified: true,
      });
      created = true;
    } catch (error) {
      // A concurrent verification may have created the same mobile first.
      if (error?.code !== 11000) throw error;
      user = await loadUser();
      if (!user) throw error;
    }
  }

  assertMobileCountryMatches(user, phone.mobileCountryCode);

  if (!user.isActive) {
    return { user, created, customerAssignmentActive: false };
  }

  if (!user.isMobileVerified) {
    user.isMobileVerified = true;
    user.mobileCountryCode = phone.mobileCountryCode;
    await user.save();
  }

  const customerAssignment = await ensureCustomerAssignment(user._id);
  return {
    user,
    created,
    customerAssignmentActive: customerAssignment.status === "active",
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
