import { aiChat } from "../controllers/chat.js";


export const chatRoutes = async (fastify, options) => {
  fastify.post("/ai/support", aiChat);
};
