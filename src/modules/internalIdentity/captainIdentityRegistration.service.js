import mongoose from "mongoose";
import { createHash } from "node:crypto";
import User from "../user/user.model.js";
import CaptainIdentityRegistrationAudit from "./captainIdentityRegistration.model.js";
import MobileVerificationProof from "./mobileVerificationProof.model.js";
import {
  normalizeMobileCountryCode,
  parseMobileNumber,
} from "../../utils/mobileNumber.js";

const duplicateKey = (error) => error?.code === 11000;

export class CaptainIdentityRegistrationError extends Error {
  constructor(statusCode, code, message) {
    super(message);
    this.name = "CaptainIdentityRegistrationError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

const normalizeEmail = (email) => {
  if (email === undefined) return null;
  if (typeof email !== "string") {
    throw new CaptainIdentityRegistrationError(
      400,
      "INVALID_EMAIL",
      "email must be a valid email address",
    );
  }
  const normalized = email.toLowerCase().trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    throw new CaptainIdentityRegistrationError(
      400,
      "INVALID_EMAIL",
      "email must be a valid email address",
    );
  }
  return normalized;
};

const normalizeRegistrationIdentifiers = (request) => {
  const email = normalizeEmail(request.email);

  let mobile = null;
  let mobileCountryCode = null;
  if (request.mobile === undefined) {
    throw new CaptainIdentityRegistrationError(
      400,
      "MOBILE_IDENTIFIER_REQUIRED",
      "A mobile number and country code are required",
    );
  }
  if (request.mobileCountryCode === undefined) {
    throw new CaptainIdentityRegistrationError(
      400,
      "MOBILE_COUNTRY_CODE_REQUIRED",
      "mobileCountryCode is required",
    );
  }
  if (request.mobile !== undefined) {
    if (typeof request.mobile !== "string") {
      throw new CaptainIdentityRegistrationError(
        400,
        "INVALID_MOBILE",
        "mobile must be a valid mobile number",
      );
    }
    try {
      const parsed = parseMobileNumber(
        request.mobile,
        request.mobileCountryCode,
      );
      mobile = parsed.mobile;
      mobileCountryCode = parsed.mobileCountryCode;
    } catch (error) {
      throw new CaptainIdentityRegistrationError(
        400,
        "INVALID_MOBILE",
        error?.message || "mobile must be a valid mobile number",
      );
    }
  } else if (request.mobileCountryCode !== undefined) {
    try {
      mobileCountryCode = normalizeMobileCountryCode(
        request.mobileCountryCode,
      );
    } catch (error) {
      throw new CaptainIdentityRegistrationError(
        400,
        "INVALID_MOBILE_COUNTRY_CODE",
        error?.message || "mobileCountryCode is invalid",
      );
    }
  }

  if (!email && !mobile) {
    throw new CaptainIdentityRegistrationError(
      400,
      "IDENTIFIER_REQUIRED",
      "At least one of email or mobile is required",
    );
  }

  return { email, mobile, mobileCountryCode };
};

const requestFingerprint = ({
  email,
  mobile,
  mobileCountryCode,
  applicationReference,
}) =>
  createHash("sha256")
    .update(JSON.stringify({
      email,
      mobile,
      mobileCountryCode,
      applicationReference,
    }))
    .digest("hex");

const hashIdentityValue = (value) =>
  value
    ? createHash("sha256").update(value).digest("hex")
    : null;

const proofHash = (proof) =>
  createHash("sha256").update(proof).digest("hex");

const findUser = async (filter, session) => {
  const query = User.findOne(filter);
  if (session) query.session(session);
  return query;
};

const withRegistrationTransaction = async (operation) => {
  let session;
  try {
    session = await mongoose.startSession();
    let result;
    await session.withTransaction(async () => {
      result = await operation(session);
    });
    return result;
  } catch (error) {
    if (
      error?.code === 20 ||
      error?.codeName === "IllegalOperation" ||
      /transaction numbers are only allowed|transactions are not supported/i.test(
        error?.message || "",
      )
    ) {
      throw new CaptainIdentityRegistrationError(
        503,
        "IDENTITY_REGISTRATION_TRANSACTIONS_UNAVAILABLE",
        "Captain identity registration is temporarily unavailable",
      );
    }
    throw error;
  } finally {
    await session?.endSession();
  }
};

export const registerCaptainGlobalIdentity = async ({
  email,
  mobile,
  mobileCountryCode,
  mobileVerificationProof,
  applicationReference,
  requestKey,
}) => {
  const identifiers = normalizeRegistrationIdentifiers({
    email,
    mobile,
    mobileCountryCode,
  });

  if (!identifiers.mobile) {
    throw new CaptainIdentityRegistrationError(
      400,
      "MOBILE_IDENTIFIER_REQUIRED",
      "A verified mobile number and country code are required",
    );
  }
  if (
    typeof mobileVerificationProof !== "string" ||
    !/^[a-f\d]{64}$/i.test(mobileVerificationProof)
  ) {
    throw new CaptainIdentityRegistrationError(
      400,
      "VALID_MOBILE_VERIFICATION_PROOF_REQUIRED",
      "A valid mobile verification proof is required",
    );
  }

  const fingerprint = requestFingerprint({
    ...identifiers,
    applicationReference,
  });
  const mobileHash = hashIdentityValue(
    `${identifiers.mobileCountryCode}${identifiers.mobile}`,
  );
  const emailHash = hashIdentityValue(identifiers.email);
  const verificationProofHash = proofHash(mobileVerificationProof);

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await withRegistrationTransaction(async (session) => {
        const priorEvent =
          await CaptainIdentityRegistrationAudit.findOne({
            operationKey: requestKey,
          }).session(session).lean();

        if (priorEvent) {
          if (
            priorEvent.applicationReference !== applicationReference ||
            priorEvent.requestFingerprint !== fingerprint
          ) {
            throw new CaptainIdentityRegistrationError(
              409,
              "IDEMPOTENCY_KEY_CONFLICT",
              "requestKey was already used for a different registration",
            );
          }
          if (
            priorEvent.mobileHash !== mobileHash ||
            priorEvent.mobileCountryCode !== identifiers.mobileCountryCode ||
            priorEvent.emailHash !== emailHash
          ) {
            throw new CaptainIdentityRegistrationError(
              409,
              "IDEMPOTENCY_KEY_CONFLICT",
              "requestKey was already used with different identity information",
            );
          }

          const proof =
            await MobileVerificationProof.findOne({
              proofHash: verificationProofHash,
            }).session(session);
          if (
            !proof ||
            proof.mobileHash !== mobileHash ||
            proof.mobileCountryCode !== identifiers.mobileCountryCode ||
            proof.expiresAt <= new Date()
          ) {
            throw new CaptainIdentityRegistrationError(
              400,
              "INVALID_OR_EXPIRED_MOBILE_VERIFICATION_PROOF",
              "Mobile verification proof is invalid or expired",
            );
          }
          if (
            proof.consumedAt &&
            proof.consumedByOperationKey !== requestKey
          ) {
            throw new CaptainIdentityRegistrationError(
              409,
              "MOBILE_VERIFICATION_PROOF_ALREADY_USED",
              "Mobile verification proof was already used",
            );
          }
          if (!proof.consumedAt) {
            proof.consumedAt = new Date();
            proof.consumedByOperationKey = requestKey;
            await proof.save({ session });
          }

          const liveUser = await User.findById(priorEvent.userId)
            .select("_id isActive isMobileVerified mobile mobileCountryCode email")
            .session(session)
            .lean();
          if (!liveUser || !liveUser.isActive) {
            throw new CaptainIdentityRegistrationError(
              403,
              "GLOBAL_USER_INACTIVE",
              "Existing global user account is unavailable or inactive",
            );
          }
          if (
            !liveUser.isMobileVerified ||
            hashIdentityValue(
              `${liveUser.mobileCountryCode || "+91"}${liveUser.mobile}`,
            ) !== mobileHash
          ) {
            throw new CaptainIdentityRegistrationError(
              409,
              "IDENTIFIER_REASSIGNED",
              "The registered mobile no longer belongs to this global user",
            );
          }
          if (
            priorEvent.emailHash &&
            hashIdentityValue(liveUser.email?.toLowerCase().trim()) !==
              priorEvent.emailHash
          ) {
            throw new CaptainIdentityRegistrationError(
              409,
              "IDENTIFIER_REASSIGNED",
              "The registered email no longer belongs to this global user",
            );
          }

          return {
            globalUserId: priorEvent.userId.toString(),
            identityCreated: priorEvent.identityCreated,
            existingIdentity: priorEvent.existingIdentity,
            actorStatus: "not_assigned",
            applicationReference,
            replayed: true,
          };
        }

        const referenceEvent =
          await CaptainIdentityRegistrationAudit.findOne({
            source: "cab-backend",
            applicationReference,
          }).session(session).lean();
        if (referenceEvent) {
          throw new CaptainIdentityRegistrationError(
            409,
            "APPLICATION_REFERENCE_CONFLICT",
            "applicationReference is already associated with a different registration",
          );
        }

        const proof =
          await MobileVerificationProof.findOne({
            proofHash: verificationProofHash,
          }).session(session);
        if (
          !proof ||
          proof.mobileHash !== mobileHash ||
          proof.mobileCountryCode !== identifiers.mobileCountryCode ||
          proof.expiresAt <= new Date()
        ) {
          throw new CaptainIdentityRegistrationError(
            400,
            "INVALID_OR_EXPIRED_MOBILE_VERIFICATION_PROOF",
            "Mobile verification proof is invalid or expired",
          );
        }
        if (proof.consumedAt) {
          throw new CaptainIdentityRegistrationError(
            409,
            proof.consumedByOperationKey === requestKey
              ? "MOBILE_VERIFICATION_PROOF_ALREADY_USED"
              : "MOBILE_VERIFICATION_PROOF_ALREADY_USED",
            "Mobile verification proof was already used",
          );
        }

        const emailMatch = identifiers.email
          ? await findUser({ email: identifiers.email }, session)
          : null;
        const mobileMatch = identifiers.mobile
          ? await findUser({
              mobile: identifiers.mobile,
            }, session)
          : null;

        if (
          mobileMatch &&
          (mobileMatch.mobileCountryCode || "+91") !==
            identifiers.mobileCountryCode
        ) {
          throw new CaptainIdentityRegistrationError(
            409,
            "MOBILE_COUNTRY_CODE_CONFLICT",
            "Mobile is already registered with a different country code",
          );
        }

        if (
          emailMatch &&
          mobileMatch &&
          emailMatch._id.toString() !== mobileMatch._id.toString()
        ) {
          throw new CaptainIdentityRegistrationError(
            409,
            "IDENTITY_IDENTIFIER_CONFLICT",
            "Email and mobile belong to different global identities",
          );
        }

        if (
          mobileMatch &&
          identifiers.email &&
          mobileMatch.email &&
          mobileMatch.email.toLowerCase().trim() !== identifiers.email
        ) {
          throw new CaptainIdentityRegistrationError(
            409,
            "EMAIL_IDENTITY_CONFLICT",
            "The supplied email belongs to a different identity",
          );
        }

        const candidate = emailMatch || mobileMatch;

        if (candidate) {
          if (!candidate.isActive) {
            throw new CaptainIdentityRegistrationError(
              403,
              "GLOBAL_USER_INACTIVE",
              "Existing global user account is inactive",
            );
          }

          if (
            mobileMatch &&
            !mobileMatch.isMobileVerified
          ) {
            throw new CaptainIdentityRegistrationError(
              409,
              "UNVERIFIED_IDENTIFIER_CONFLICT",
              "The matching mobile is not verified for safe identity reuse",
            );
          }

          if (
            emailMatch &&
            !mobileMatch &&
            candidate.mobile &&
            (
              candidate.mobile !== identifiers.mobile ||
              (candidate.mobileCountryCode || "+91") !==
                identifiers.mobileCountryCode
            )
          ) {
            throw new CaptainIdentityRegistrationError(
              409,
              "MOBILE_EMAIL_CONFLICT",
              "The supplied mobile conflicts with the existing email identity",
            );
          }

          let candidateChanged = false;
          if (identifiers.mobile && !candidate.mobile) {
            candidate.mobile = identifiers.mobile;
            candidate.mobileCountryCode = identifiers.mobileCountryCode;
            candidate.isMobileVerified = true;
            candidateChanged = true;
          }
          if (identifiers.email && !candidate.email) {
            candidate.email = identifiers.email;
            candidate.isEmailVerified = false;
            candidateChanged = true;
          }
          if (candidateChanged) {
            await candidate.save({ session });
          }

          proof.consumedAt = new Date();
          proof.consumedByOperationKey = requestKey;
          await proof.save({ session });

          await CaptainIdentityRegistrationAudit.create([{
            userId: candidate._id,
            actorType: "captain",
            action: "registered",
            source: "cab-backend",
            applicationReference,
            operationKey: requestKey,
            identityCreated: false,
            existingIdentity: true,
            requestFingerprint: fingerprint,
            mobileHash,
            mobileCountryCode: identifiers.mobileCountryCode,
            emailHash,
            timestamp: new Date(),
          }], { session });

          return {
            globalUserId: candidate._id.toString(),
            identityCreated: false,
            existingIdentity: true,
            actorStatus: "not_assigned",
            applicationReference,
            replayed: false,
          };
        }

        const [created] = await User.create([{
          email: identifiers.email,
          mobile: identifiers.mobile,
          mobileCountryCode: identifiers.mobileCountryCode,
          type: "customer",
          providers: [],
          isActive: true,
          isEmailVerified: false,
          isMobileVerified: true,
        }], { session });

        proof.consumedAt = new Date();
        proof.consumedByOperationKey = requestKey;
        await proof.save({ session });

        await CaptainIdentityRegistrationAudit.create([{
          userId: created._id,
          actorType: "captain",
          action: "registered",
          source: "cab-backend",
          applicationReference,
          operationKey: requestKey,
          identityCreated: true,
          existingIdentity: false,
          requestFingerprint: fingerprint,
          mobileHash,
          mobileCountryCode: identifiers.mobileCountryCode,
          emailHash,
          timestamp: new Date(),
        }], { session });

        return {
          globalUserId: created._id.toString(),
          identityCreated: true,
          existingIdentity: false,
          actorStatus: "not_assigned",
          applicationReference,
          replayed: false,
        };
      });
    } catch (error) {
      if (!duplicateKey(error)) throw error;
      if (attempt > 0) {
        throw new CaptainIdentityRegistrationError(
          409,
          "IDEMPOTENCY_OR_REFERENCE_CONFLICT",
          "requestKey or applicationReference conflicts with an existing registration",
        );
      }
    }
  }
};
