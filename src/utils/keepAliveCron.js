import cron from "node-cron";
import axios from "axios";

const DEFAULT_SCHEDULE = "*/10 * * * *";

export function startKeepAliveCron() {
  const targetUrl = process.env.KEEP_ALIVE_URL;
  const cronSchedule = process.env.KEEP_ALIVE_CRON || DEFAULT_SCHEDULE;

  if (!targetUrl) {
    console.log("[KeepAlive] Skipping keepalive cron. KEEP_ALIVE_URL is not set.");
    return null;
  }

  console.log(
    `[KeepAlive] Scheduling keepalive ping for ${targetUrl} on "${cronSchedule}"`,
  );

  return cron.schedule(cronSchedule, async () => {
    try {
      const response = await axios.get(targetUrl, {
        timeout: 10000,
        headers: {
          "User-Agent": "hirekar-keepalive-cron",
        },
      });

      console.log(
        `[KeepAlive] Ping success: ${response.status} ${response.statusText}`,
      );
    } catch (error) {
      console.error(
        "[KeepAlive] Ping failed:",
        error?.response?.status || error?.message || error,
      );
    }
  });
}
