import { groq } from "../config/ai.js";
import { fetchUserContext, supabase } from "../config/db.js";
import { getAuthenticatedUser } from "../utils/auth.js";
import { savePushTokenForUser } from "../services/push.service.js";

export const registerPushToken = async (request, reply) => {
  try {
    const user = await getAuthenticatedUser(request);
    const { token, app } = request.body;

    if (!token || !app) {
      return reply.status(400).send({ message: "Token and app are required" });
    }

    await savePushTokenForUser({
      userId: user.id,
      app,
      token,
    });

    return reply.status(200).send({ message: "Push token registered" });
  } catch (error) {
    console.error("Push token registration error:", error);
    return reply.status(500).send({ message: "Unable to register push token" });
  }
};

export const getNotifications = async (request, reply) => {
  try {
    const { userId } = request.body;
    if (!userId) return reply.status(400).send({ message: "Missing userId" });

    const { data: user } = await supabase
      .from("users")
      .select("*")
      .eq("id", userId);

    const { data: userJobs } = await supabase
      .from("jobs")
      .select("*")
      .eq("user_id", userId);

    const prompt = `
You are a notification generator for the mobile app "HireKar".
User you have to greet every day: ${JSON.stringify(user)}
User jobs: ${JSON.stringify(userJobs)}

App context:
- HireKar allows users to book skilled workers (any type of workers)
- Users may receive notifications about booking reminders, new offers, available workers, or safety tips
- Messages should motivate users to book a worker, remind them about pending bookings, or inform about worker availability
- Messages must be concise, friendly, and relevant
- Messages should **only be one notification per request**, not multiple options
- Do NOT include offensive, irrelevant, or inappropriate content
- Be as funnuy as you can be 
- Never send same notifications
- This app is for any work like electrician, plumber, carpenter, painter, etc.

Return **only the notification text as a single string**, without numbering, bullet points, or extra options.
`;

    let message = "HireKar: Check worker availability today!";
    try {
      const completion = await groq.chat.completions.create({
        model: "openai/gpt-oss-120b",
        messages: [{ role: "user", content: prompt }],
        temperature: 0.5,
      });
      message = completion.choices[0]?.message?.content?.trim() || message;
    } catch (aiErr) {
      console.error("Groq AI error:", aiErr);
    }

    return reply.status(200).send({ message });
  } catch (err) {
    console.error("Unexpected error:", err);
    return reply
      .status(500)
      .send({ message: "HireKar: Check worker availability today!" });
  }
};
