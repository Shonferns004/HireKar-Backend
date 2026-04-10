import { chatRoutes } from "./chat.js";
import { courseRoutes } from "./course.js";
import { jobsRoutes } from "./jobs.js";
import { notificationRoutes } from "./notifications.js";
import { authRoutes } from "./user.js";

const prefix = "/api";
export const registerRoutes = async (fastify) => {
  fastify.register(authRoutes, { prefix: prefix });
  fastify.register(courseRoutes, { prefix: prefix });
  fastify.register(jobsRoutes, { prefix: prefix });
  fastify.register(notificationRoutes, { prefix: prefix });
  fastify.register(chatRoutes, { prefix: prefix });
};
