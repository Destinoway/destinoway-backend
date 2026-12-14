import { sendEmail } from "../../utils/sendEmail.js";
import { verifyEmailTemplate } from "./email.templates.js";
import { generateEmailVerificationToken } from "../../utils/authentication/token.util.js";

export const sendVerificationEmail = async (user) => {
  const token = generateEmailVerificationToken(user);

const verifyLink = `${process.env.CLIENT_URL}/api/v1/auth/verify-email?token=${token}`;

  const html = verifyEmailTemplate(user.name, verifyLink);

  await sendEmail({
    to: user.email,
    subject: "Verify your email",
    html,
  });
};
