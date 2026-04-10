import { groq } from "../config/ai.js";
import { supabase } from "../config/db.js";
import { cancelActiveBooking } from "../services/cancel.service.js";
import { buildSupportContext } from "../services/message.service.js";

export const aiChat = async (req, reply) => {
  const { conversationId, message, userId } = req.body;

  /* 1 — save user message */
  await supabase.from("support_messages").insert({
    conversation_id: conversationId,
    sender: "user",
    message,
  });

  /* 2 — load history */
  const { data: history } = await supabase
    .from("support_messages")
    .select("sender,message")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: true })
    .limit(15);

  const chatHistory = (history || []).map((m) => ({
    role: m.sender === "user" ? "user" : "assistant",
    content: m.message,
  }));

  /* 3 — build real database context */
  const context = await buildSupportContext(userId);

  const contextPrompt = `
USER:
Name: ${context.profile?.name ?? "Unknown"}

ACTIVE BOOKING:
${
  context.activeJob
    ? `
Status: ${context.activeJob.status}
Worker: ${context.activeJob?.worker?.name ?? "ASSIGNED"}
Price: ₹${context.activeJob.final_total}
`
    : "No active booking"
}

LAST JOB:
${
  context.lastJob
    ? `Completed at ${context.lastJob.completed_at} for ₹${context.lastJob.price}`
    : "None"
}
`;

  /* 4 — call Groq */
  const completion = await groq.chat.completions.create({
    model: "llama-3.3-70b-versatile",
    messages: [
      {
        role: "system",
        content: `
You are HireKar support assistant.

HireKar is a home service booking app.
You help users with bookings, cancellations, payments and worker arrival.

Use real system data below:

${contextPrompt}

Rules:
- Be friendly
- Max 3 sentences
- Never expose private data
- Never say you are an AI
- If no active job, clearly say it
`,
      },
      ...chatHistory,
      { role: "user", content: message },
    ],
    temperature: 0.4,
    tools: [
      {
        type: "function",
        function: {
          name: "cancel_booking",
          description:
            "Cancel user's active booking when user requests cancellation",
          parameters: {
            type: "object",
            properties: {},
          },
        },
      },
    ],

    tool_choice: "auto",
  });

  const toolCall = completion.choices[0]?.message?.tool_calls?.[0];

  let aiReply;

  if (toolCall) {
    if (toolCall.function.name === "cancel_booking") {
      const result = await cancelActiveBooking(userId);

      aiReply =
 result.message ??
 "I couldn’t process your request right now.";
    }
  } else {
    aiReply = completion?.choices?.[0]?.message?.content ?? "I’m here to help.";
  }

  /* 5 — store AI reply */
  await supabase.from("support_messages").insert({
    conversation_id: conversationId,
    sender: "ai",
    message: aiReply,
  });

  return reply.send({ ok: true });
};
