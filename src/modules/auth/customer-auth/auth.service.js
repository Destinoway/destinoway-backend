import User from "../../user/user.model.js";
import { ensureCustomerAssignment } from "../../user/userActorAssignment.service.js";
import { assertMobileCountryMatches, normalizeMobileCountryCode } from "../../../utils/mobileNumber.js";

const ensureActorAssignmentForCustomer = async (user) => {
  if (user?.type === "customer") {
    await ensureCustomerAssignment(user._id || user.id);
  }
  return user;
};

export const findOrCreateAndMergeUser = async ({
  email,
  mobile,
  mobileCountryCode = "+91",
  name,
  avatar,
  googleId,
  provider,
}) => {
  try {

    if (email) email = email.toLowerCase().trim();
    if (mobile) mobile = mobile.trim();

    let userByGoogle = null;
    let userByEmail = null;
    let userByMobile = null;

    if (googleId) userByGoogle = await User.findOne({ googleId });
    if (email) userByEmail = await User.findOne({ email });
    if (mobile) userByMobile = await User.findOne({ mobile });

    if (provider === "google") {
      // The account that owns this email wins. A googleId linked earlier to a
      // different account (e.g. one whose email was later changed) is moved
      // here, otherwise Google login keeps opening that old account.
      if (
        userByGoogle &&
        (!userByEmail || userByGoogle._id.equals(userByEmail._id))
      ) {
        return ensureActorAssignmentForCustomer(userByGoogle);
      }

      if (userByEmail) {
        if (userByGoogle) {
          userByGoogle.googleId = undefined;
          userByGoogle.providers = (userByGoogle.providers || []).filter(
            (item) => item !== "google",
          );
          await userByGoogle.save();
        }

        if (!Array.isArray(userByEmail.providers)) userByEmail.providers = [];

        userByEmail.googleId = googleId;
        userByEmail.avatar = userByEmail.avatar || avatar;
        userByEmail.name = userByEmail.name || name;
        userByEmail.isEmailVerified = true;

        if (!userByEmail.providers.includes("google")) {
          userByEmail.providers.push("google");
        }

        await userByEmail.save();
        return ensureActorAssignmentForCustomer(userByEmail);
      }

      // 🔥 NEW USER
      const user = await User.create({
        email,
        name: name || "",
        avatar: avatar || null,
        googleId,
        providers: ["google"],
        type: "customer",
        isEmailVerified: true,
        isActive: true,
      });
      return ensureActorAssignmentForCustomer(user);
    }

    if (provider === "otp") {
      mobileCountryCode = normalizeMobileCountryCode(mobileCountryCode);
      assertMobileCountryMatches(userByMobile, mobileCountryCode);
      if (userByMobile) {

        userByMobile.isMobileVerified = true;
        userByMobile.mobileCountryCode = mobileCountryCode;

        if (!userByMobile.providers.includes("otp")) {
          userByMobile.providers.push("otp");
        }

        await userByMobile.save();
        return ensureActorAssignmentForCustomer(userByMobile);
      }

      // 🔥 NEW USER
      const user = await User.create({
        mobile,
        mobileCountryCode,
        providers: ["otp"],
        type: "customer",
        isMobileVerified: true,
        isActive: true,
      });
      return ensureActorAssignmentForCustomer(user);
    }

    if (provider === "email") {
      if (userByEmail) {

        userByEmail.isEmailVerified = true;

        if (!userByEmail.providers.includes("email")) {
          userByEmail.providers.push("email");
        }

        await userByEmail.save();
        return ensureActorAssignmentForCustomer(userByEmail);
      }

      const user = await User.create({
        email,
        providers: ["email"],
        type: "customer",
        isEmailVerified: true,
        isActive: true,
      });
      return ensureActorAssignmentForCustomer(user);
    }

    throw new Error("Invalid auth provider");
  } catch (err) {
    throw err;
  }
};
