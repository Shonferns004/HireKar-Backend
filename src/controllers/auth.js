import { supabase } from "../config/db.js";
import { sendWelcomeEmail } from "../services/email.service.js";
import { randomUUID } from "crypto";

export const sendUserWelcomeMail = async (req, reply) => {
  const { name, email, code } = req.body;

  if (!email || !name || !code) {
    return reply.code(400).send({ error: "Missing email, name or code" });
  }

  try {
    await sendWelcomeEmail(email, name, code);
    return reply.send({ success: true, message: "Email sent successfully" });
  } catch (err) {
    console.error("Email error:", err);
    return reply.code(500).send({ error: "Failed to send email" });
  }
};

export const createWorker = async (req, reply) => {
  const { name, email, code, phone } = req.body;

  if (!name || !email || !code || !phone) {
    return reply.code(400).send({ error: "All details are required" });
  }

  try {
    await sendWelcomeEmail(email, name, code);

    const { data, error } = await supabase.from("workers").upsert(
      [
        {
          id: randomUUID(),
          phone,
          name,
          email,
          code,
          status: "Pending Login",
        },
      ],
      { onConflict: "phone" },
    );

    if (error) throw error;

    return reply.send({
      success: true,
      message: "Worker created and verification code sent",
      worker: data,
    });
  } catch (err) {
    console.error("Create worker error:", err);
    return reply.code(500).send({ error: err.message });
  }
};
