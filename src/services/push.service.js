import axios from "axios";
import { supabase } from "../config/db.js";

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
const VALID_APPS = new Set(["hire", "worker"]);

const getUserRecord = async (userId) => {
  const { data, error } = await supabase.auth.admin.getUserById(userId);

  if (error) {
    throw error;
  }

  return data?.user ?? null;
};

export const savePushTokenForUser = async ({ userId, app, token }) => {
  if (!VALID_APPS.has(app)) {
    throw new Error("Invalid app");
  }

  const user = await getUserRecord(userId);
  if (!user) {
    throw new Error("User not found");
  }

  const currentMetadata = user.user_metadata ?? {};
  const notificationTokens = currentMetadata.notification_tokens ?? {};

  const { error } = await supabase.auth.admin.updateUserById(userId, {
    user_metadata: {
      ...currentMetadata,
      notification_tokens: {
        ...notificationTokens,
        [app]: token,
      },
    },
  });

  if (error) {
    throw error;
  }
};

export const sendPushNotificationToUser = async ({
  userId,
  app,
  title,
  body,
  data = {},
}) => {
  if (!userId || !VALID_APPS.has(app)) {
    return { ok: false, reason: "invalid_target" };
  }

  const user = await getUserRecord(userId);
  const token = user?.user_metadata?.notification_tokens?.[app];

  if (!token) {
    return { ok: false, reason: "missing_token" };
  }

  await axios.post(
    EXPO_PUSH_URL,
    {
      to: token,
      title,
      body,
      data,
      sound: "default",
      priority: "high",
    },
    {
      headers: {
        "Content-Type": "application/json",
      },
    },
  );

  return { ok: true };
};

export const trySendPushNotification = async (payload) => {
  try {
    return await sendPushNotificationToUser(payload);
  } catch (error) {
    console.error("Push notification error:", error?.response?.data || error);
    return { ok: false, reason: "send_failed" };
  }
};
