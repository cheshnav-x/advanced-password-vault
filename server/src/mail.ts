import nodemailer from "nodemailer";

const user = process.env.SMTP_USER?.trim();
const pass = process.env.SMTP_PASS?.replace(/\s/g, "");
const port = Number(process.env.SMTP_PORT || 587);

const transporter =
  user && pass
    ? nodemailer.createTransport({
        host: process.env.SMTP_HOST || "smtp.gmail.com",
        port,
        secure: port === 465,
        requireTLS: port !== 465,
        auth: { user, pass },
      })
    : null;

async function send(to: string, subject: string, text: string): Promise<void> {
  if (!transporter) {
    console.log(`\n[Email not set up] To: ${to}\n${text}\n`);
    return;
  }
  await transporter.sendMail({ from: `"Secure Vault" <${user}>`, to, subject, text });
}

export const sendCodeMail = (to: string, code: string) =>
  send(to, "Your Secure Vault code", `Your verification code is ${code}. It expires in 5 minutes.`);

export const sendAccountExistsMail = (to: string) =>
  send(to, "You already have a vault", "An account already exists for this email. Please log in instead.");