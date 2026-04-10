import "dotenv/config";
import Fastify from "fastify";
import fastifySocketIO from "fastify-socket.io";
import { registerRoutes } from "./src/routes/index.js";
import { PORT } from "./src/config/config.js";
import errorHandler from "./src/middleware/error.js";
import notFound from "./src/middleware/not-found.js";
import fastifyCors from "@fastify/cors";

// Import the scheduler function
import { scheduleCancelledTasksCleanup } from "./src/utils/autoDelete.js";
import "./src/utils/autoCancelJobs.js"; // if needed
import { startDispatchEngine } from "./src/nexus/dispatchEngine.js";
import { recoverPendingJobs } from "./src/nexus/recovery.js";
import { schedulePendingScheduledJobs } from "./src/utils/scheduledJobTimers.js";
import { startKeepAliveCron } from "./src/utils/keepAliveCron.js";

const app = Fastify({ trustProxy: true });

await app.register(fastifyCors, {
  origin: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
});

app.get("/health", async () => ({
  ok: true,
  timestamp: new Date().toISOString(),
}));

app.setErrorHandler(errorHandler);
app.setNotFoundHandler(notFound);

await registerRoutes(app);

const start = async () => {
  try {
    await app.listen({
      port: PORT,
      host: "0.0.0.0",
    });

    startDispatchEngine();

    console.log(`Server running on http://localhost:${PORT}`);

    // Start the cron job AFTER server is ready
    scheduleCancelledTasksCleanup();
    startKeepAliveCron();
    await schedulePendingScheduledJobs();
    await recoverPendingJobs();
  } catch (error) {
    app.log.error(error);
    process.exit(1);
  }
};

start();
