import mongoose from "mongoose";
import User from "./user.model.js";
import UserActorAssignment from "./userActorAssignment.model.js";
import UserActorAssignmentAudit from "./userActorAssignmentAudit.model.js";

const CUSTOMER_ASSIGNMENT_SOURCE = "customer-auth";
const CUSTOMER_ASSIGNMENT_PERFORMER = "main-backend:customer-auth";
const CAB_SERVICE_SOURCE = "cab-backend";
const duplicateKey = (error) => error?.code === 11000;

export class ActorAssignmentError extends Error {
  constructor(statusCode, code, message) {
    super(message);
    this.name = "ActorAssignmentError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

const normalizeUserId = (userId) => {
  const value = userId?._id ?? userId;
  if (!mongoose.Types.ObjectId.isValid(value)) {
    throw new TypeError("A valid user ID is required");
  }
  return new mongoose.Types.ObjectId(value);
};

const sameOperation = (event, { action, userId, reference, performedBy }) =>
  event.action === action &&
  event.actorType === "captain" &&
  event.userId.toString() === userId.toString() &&
  event.source === CAB_SERVICE_SOURCE &&
  (event.reference ?? null) === (reference ?? null) &&
  event.performedBy === performedBy;

const withAssignmentTransaction = async (operation) => {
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
      throw new ActorAssignmentError(
        503,
        "ACTOR_ASSIGNMENT_TRANSACTIONS_UNAVAILABLE",
        "Captain assignment service is unavailable",
      );
    }
    throw error;
  } finally {
    await session?.endSession();
  }
};

const runIdempotentActorOperation = async ({
  globalUserId,
  action,
  reference,
  operationKey,
  performedBy,
}) => {
  let userId;
  try {
    userId = normalizeUserId(globalUserId);
  } catch {
    throw new ActorAssignmentError(400, "INVALID_GLOBAL_USER_ID", "globalUserId must be a valid MongoDB ObjectId");
  }

  const request = { action, userId, reference, performedBy };
  const actorFilter = { userId, actorType: "captain" };

  // A competing request with the same operation key can win the unique index
  // race. Retry once so the loser can observe and validate the committed event.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await withAssignmentTransaction(async (session) => {
        const priorEvent = await UserActorAssignmentAudit.findOne({ operationKey })
          .session(session)
          .lean();
        if (priorEvent) {
          if (!sameOperation(priorEvent, request)) {
            throw new ActorAssignmentError(
              409,
              "IDEMPOTENCY_KEY_CONFLICT",
              "operationKey was already used for a different operation",
            );
          }
          return {
            globalUserId: userId.toString(),
            actorType: "captain",
            status: priorEvent.metadata?.resultingStatus || (action === "granted" ? "active" : "revoked"),
            operationKey,
            replayed: true,
          };
        }

        const referenceEvent = await UserActorAssignmentAudit.findOne({
          source: CAB_SERVICE_SOURCE,
          actorType: "captain",
          action,
          reference,
        }).session(session).lean();
        if (referenceEvent && referenceEvent.userId.toString() !== userId.toString()) {
          throw new ActorAssignmentError(
            409,
            "ACTOR_REFERENCE_CONFLICT",
            "Reference is already associated with a different Captain assignment",
          );
        }

        const user = await User.findById(userId).select("_id isActive").session(session).lean();
        if (!user) {
          throw new ActorAssignmentError(404, "GLOBAL_USER_NOT_FOUND", "Global user was not found");
        }
        if (!user.isActive) {
          throw new ActorAssignmentError(403, "GLOBAL_USER_INACTIVE", "Global user account is inactive");
        }

        let assignment = await UserActorAssignment.findOne(actorFilter).session(session);
        let resultingStatus;

        if (action === "granted") {
          if (assignment?.status === "active") {
            throw new ActorAssignmentError(
              409,
              "CAPTAIN_ASSIGNMENT_ALREADY_ACTIVE",
              "Captain assignment is already active; retry the original operationKey",
            );
          }

          if (assignment?.status === "revoked" && assignment.grantReference === reference) {
            throw new ActorAssignmentError(
              409,
              "NEW_GRANT_REFERENCE_REQUIRED",
              "A new approved application reference is required to grant a previously revoked assignment",
            );
          }

          if (!assignment) {
            [assignment] = await UserActorAssignment.create(
              [{
                ...actorFilter,
                status: "active",
                grantSource: CAB_SERVICE_SOURCE,
                grantReference: reference,
                grantedAt: new Date(),
                grantedBy: `${CAB_SERVICE_SOURCE}:${performedBy}`,
                revokedAt: null,
                revokedBy: null,
                revokeReference: null,
              }],
              { session },
            );
          } else {
            assignment.status = "active";
            assignment.grantSource = CAB_SERVICE_SOURCE;
            assignment.grantReference = reference;
            assignment.grantedAt = new Date();
            assignment.grantedBy = `${CAB_SERVICE_SOURCE}:${performedBy}`;
            assignment.revokedAt = null;
            assignment.revokedBy = null;
            assignment.revokeReference = null;
            await assignment.save({ session });
          }
          resultingStatus = "active";
        } else {
          if (!assignment) {
            throw new ActorAssignmentError(
              404,
              "CAPTAIN_ASSIGNMENT_NOT_FOUND",
              "Captain assignment was not found",
            );
          }
          if (assignment.status === "active") {
            assignment.status = "revoked";
            assignment.revokedAt = new Date();
            assignment.revokedBy = `${CAB_SERVICE_SOURCE}:${performedBy}`;
            assignment.revokeReference = reference;
            await assignment.save({ session });
          }
          resultingStatus = "revoked";
        }

        await UserActorAssignmentAudit.create(
          [{
            userId,
            actorType: "captain",
            action,
            source: CAB_SERVICE_SOURCE,
            reference,
            operationKey,
            performedBy,
            timestamp: new Date(),
            metadata: { resultingStatus },
          }],
          { session },
        );

        return {
          globalUserId: userId.toString(),
          actorType: "captain",
          status: resultingStatus,
          operationKey,
          replayed: false,
        };
      });
    } catch (error) {
      if (!duplicateKey(error)) throw error;
      if (attempt > 0) {
        throw new ActorAssignmentError(
          409,
          "IDEMPOTENCY_OR_REFERENCE_CONFLICT",
          "operationKey or reference conflicts with an existing actor assignment operation",
        );
      }
    }
  }
};

export const grantCaptainAssignment = (request) =>
  runIdempotentActorOperation({ ...request, action: "granted" });

export const revokeCaptainAssignment = (request) =>
  runIdempotentActorOperation({ ...request, action: "revoked" });

export const ensureCustomerAssignment = async (userId) => {
  const normalizedUserId = normalizeUserId(userId);
  const assignmentFilter = {
    userId: normalizedUserId,
    actorType: "customer",
  };

  try {
    await UserActorAssignment.updateOne(
      assignmentFilter,
      {
        $setOnInsert: {
          ...assignmentFilter,
          status: "active",
          grantSource: CUSTOMER_ASSIGNMENT_SOURCE,
          grantReference: null,
          grantedAt: new Date(),
          grantedBy: CUSTOMER_ASSIGNMENT_PERFORMER,
          revokedAt: null,
          revokedBy: null,
          revokeReference: null,
        },
      },
      { upsert: true, runValidators: true, setDefaultsOnInsert: true },
    );
  } catch (error) {
    // Concurrent upserts may race on the unique (userId, actorType) index.
    if (!duplicateKey(error)) throw error;
  }

  const assignment = await UserActorAssignment.findOne(assignmentFilter);
  if (!assignment) throw new Error("Customer actor assignment could not be loaded");

  // A customer login must never silently reactivate a revoked assignment.
  if (assignment.status !== "active") return assignment;

  // Deterministic operation key makes audit insertion retry-safe and repairs
  // the narrow failure case where assignment creation succeeded first.
  try {
    await UserActorAssignmentAudit.create({
      userId: normalizedUserId,
      actorType: "customer",
      action: "granted",
      source: CUSTOMER_ASSIGNMENT_SOURCE,
      reference: null,
      operationKey: `customer-assignment:${normalizedUserId.toString()}:initial-grant`,
      performedBy: CUSTOMER_ASSIGNMENT_PERFORMER,
      timestamp: assignment.grantedAt || new Date(),
    });
  } catch (error) {
    if (!duplicateKey(error)) throw error;
  }

  return assignment;
};

export const getUserActorAssignments = async (userId) => {
  const normalizedUserId = normalizeUserId(userId);
  return UserActorAssignment.find({ userId: normalizedUserId })
    .sort({ actorType: 1 })
    .lean();
};

export const getUserActorAssignment = async (userId, actorType) => {
  if (!["customer", "captain"].includes(actorType)) {
    throw new TypeError("A supported actor type is required");
  }
  const normalizedUserId = normalizeUserId(userId);
  return UserActorAssignment.findOne({ userId: normalizedUserId, actorType }).lean();
};

export const getActiveActors = async (userId) => {
  const normalizedUserId = normalizeUserId(userId);
  const assignments = await UserActorAssignment.find({
    userId: normalizedUserId,
    status: "active",
  })
    .select("actorType")
    .lean();

  return assignments.map(({ actorType }) => actorType);
};
