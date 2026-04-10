import { createWorker, sendUserWelcomeMail } from "../controllers/auth.js"


export const authRoutes = async (fastify, options) => {
    fastify.post('/send-mail',sendUserWelcomeMail)
    fastify.post('/create-worker',createWorker)
}