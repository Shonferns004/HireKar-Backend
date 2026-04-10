// src/utils/autoDelete.js
import { supabase } from "../config/db.js";
import cron from "node-cron";

export async function deleteCancelledTasks() {
  try {
    const twoDaysAgo = new Date();
    twoDaysAgo.setDate(twoDaysAgo.getDate() - 2);

    const { error, count } = await supabase
      .from("jobs")
      .delete({ returning: "minimal" }) // Use "representation" if you want deleted rows
      .lt("created_at", twoDaysAgo.toISOString())
      .in("status", [
        "CANCELLED",
        "REJECTED",
        "CANCELLED_BY_USER",
        "CANCELLED_BY_WORKER",
        "AUTO_CANCELLED",
      ]);

    if (error) {
      console.error(
        "[AutoDelete] Failed to delete cancelled tasks:",
        error.message,
      );
      return { success: false, error: error.message };
    }

    console.log(
      `[AutoDelete] Deleted ${count || 0} cancelled tasks older than 2 days`,
    );
    return { success: true, deletedCount: count || 0 };
  } catch (err) {
    console.error("[AutoDelete] Error deleting cancelled tasks:", err.message);
    return { success: false, error: err.message };
  }
}

// Export a function to schedule the cron job
export function scheduleCancelledTasksCleanup() {
  // Runs every 2 days at midnight
  cron.schedule("0 0 */2 * *", async () => {
    console.log("[AutoDelete] Running cancelled tasks cleanup...");
    await deleteCancelledTasks();
  });
}
