

import { parseMobileNumber } from "../../../../utils/mobileNumber.js";
import {
  checkTwilioVerification,
  startTwilioVerification,
} from "./twilioVerify.service.js";
import { randomBytes, createHash } from "node:crypto";
import MobileVerificationProof from "../../../internalIdentity/mobileVerificationProof.model.js";

export const sendOTPService = async (mobile, countryCode) => {
  const phone = parseMobileNumber(mobile, countryCode);

  return startTwilioVerification(phone.mobile, phone.mobileCountryCode);
};

export const verifyOTPService = async (mobile, otp, countryCode) => {
  const phone = parseMobileNumber(mobile, countryCode);

  return checkTwilioVerification(phone.mobile, String(otp), phone.mobileCountryCode);
};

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
