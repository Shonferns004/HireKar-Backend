import nodemailer from "nodemailer";

export const sendWelcomeEmail = async (to, name, code) => {
  const transporter = nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 587,
    secure: false,
    auth: {
      user: process.env.SMTP_EMAIL,
      pass: process.env.SMTP_PASSWORD,
    },
  });
  console.log(to)

  const htmlTemplate = `
<div style="background-color:#f3f4f6; padding:40px 10px; font-family:Segoe UI, Roboto, Arial, sans-serif;">
  <div style="max-width:600px; margin:auto; background:#ffffff; border-radius:14px; overflow:hidden; box-shadow:0 10px 25px rgba(0,0,0,0.08);">

    <!-- Header -->
    <div style="background:linear-gradient(135deg, #6366f1, #3b82f6); padding:24px 30px; color:#ffffff;">
      <h1 style="margin:0; font-size:22px;">Welcome aboard 🚀</h1>
      <p style="margin-top:6px; font-size:14px; opacity:0.9;">Secure access to your account</p>
    </div>

    <!-- Body -->
    <div style="padding:32px; color:#111827;">
      <p style="font-size:15px;">Hi <strong>${name}</strong>,</p>

      <p style="font-size:14px; line-height:1.7; color:#374151;">
        We’re excited to have you with us! Use the verification code below to complete your sign-in process.
      </p>

      <!-- OTP Box -->
      <div style="margin:28px 0; text-align:center;">
        <p style="font-size:13px; margin-bottom:8px; color:#6b7280;">Your one-time verification code</p>
        <div style="display:inline-block; background:#eef2ff; color:#4338ca; font-size:30px; letter-spacing:8px; padding:14px 36px; border-radius:12px; font-weight:700;">
          ${code}
        </div>
      </div>

      <p style="font-size:13px; line-height:1.6; color:#4b5563;">
        This code will expire in <strong>5 minutes</strong>. Do not share this code with anyone for security reasons.
      </p>

      <p style="margin-top:26px; font-size:14px;">
        Cheers,<br/>
        <strong>HireKar Team</strong>
      </p>
    </div>

    <!-- Footer -->
    <div style="background:#f9fafb; padding:14px; text-align:center; font-size:11px; color:#6b7280;">
      © ${new Date().getFullYear()} HireKar · All rights reserved
    </div>

  </div>
</div>
`;



  await transporter.sendMail({

    from: `"HireKar" <${process.env.SMTP_EMAIL}>`,
    to,
    subject: "Welcome to HireKar",
    text: `Hello ${name}, your security code is ${code}`,
    html: htmlTemplate
  });
};
