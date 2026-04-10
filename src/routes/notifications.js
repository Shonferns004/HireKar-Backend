import {
  getNotifications,
  registerPushToken,
} from "../controllers/notifications.js";

export const notificationRoutes = async (fastify, options) => {
  fastify.post("/get-notification", getNotifications);
  fastify.post("/notifications/register-token", registerPushToken);
};
