export const createOtpAbuseTestStore = (getNow = () => Date.now()) => {
  const requestsByMobile = new Map();
  const requestsByIp = new Map();
  const failuresByMobile = new Map();
  const lockoutsByMobile = new Map();
  const locksByMobile = new Map();
  const consumedByMobile = new Map();

  const recentRequests = (map, key, now, windowMs) => {
    const recent = (map.get(key) || []).filter(
      (timestamp) => timestamp > now - windowMs,
    );
    map.set(key, recent);
    return recent;
  };

  const recordFailure = (mobileId, policy) => {
    const now = getNow();
    const existing = failuresByMobile.get(mobileId);
    const failures =
      existing && existing.expiresAt > now ? existing.count + 1 : 1;
    failuresByMobile.set(mobileId, {
      count: failures,
      expiresAt:
        existing && existing.expiresAt > now
          ? existing.expiresAt
          : now + policy.lockoutSeconds * 1000,
    });

    if (failures >= policy.maxFailedAttempts) {
      lockoutsByMobile.set(
        mobileId,
        now + policy.lockoutSeconds * 1000,
      );
      return "locked";
    }
    return "failed";
  };

  return {
    async begin({
      mobileId,
      ipId,
      token,
      mockCandidate,
      now,
      policy,
    }) {
      const mobileRequests = recentRequests(
        requestsByMobile,
        mobileId,
        now,
        policy.windowSeconds * 1000,
      );
      const ipRequests = recentRequests(
        requestsByIp,
        ipId,
        now,
        policy.windowSeconds * 1000,
      );
      if (
        mobileRequests.length >= policy.maxRequestsPerMobile ||
        ipRequests.length >= policy.maxRequestsPerIp
      ) {
        return "rate";
      }

      mobileRequests.push(now);
      ipRequests.push(now);
      if ((lockoutsByMobile.get(mobileId) || 0) > now) return "locked";

      const lock = locksByMobile.get(mobileId);
      if (lock && lock.expiresAt > now) return "busy";

      if ((consumedByMobile.get(mobileId) || 0) > now && mockCandidate) {
        return recordFailure(mobileId, policy) === "locked"
          ? "locked"
          : "consumed";
      }

      locksByMobile.set(mobileId, {
        token,
        expiresAt: now + policy.lockTtlSeconds * 1000,
      });
      return "ok";
    },
    async succeed({
      mobileId,
      token,
      mockCandidate,
      policy,
      now,
    }) {
      const lock = locksByMobile.get(mobileId);
      if (!lock || lock.token !== token || lock.expiresAt <= now) return "lost";

      if ((consumedByMobile.get(mobileId) || 0) > now && mockCandidate) {
        locksByMobile.delete(mobileId);
        return recordFailure(mobileId, policy) === "locked"
          ? "locked"
          : "consumed";
      }

      if (mockCandidate) {
        consumedByMobile.set(
          mobileId,
          now + policy.mockConsumptionTtlSeconds * 1000,
        );
      }
      failuresByMobile.delete(mobileId);
      lockoutsByMobile.delete(mobileId);
      locksByMobile.delete(mobileId);
      return "ok";
    },
    async fail({ mobileId, token, policy }) {
      const lock = locksByMobile.get(mobileId);
      if (!lock || lock.token !== token) return "lost";
      locksByMobile.delete(mobileId);
      return recordFailure(mobileId, policy);
    },
    async release({ mobileId, token }) {
      const lock = locksByMobile.get(mobileId);
      if (lock?.token === token) locksByMobile.delete(mobileId);
    },
  };
};
