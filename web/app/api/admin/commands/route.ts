import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { adminAuthorized, json } from "@/lib/security";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  if (!adminAuthorized(req)) return json({ error: "Unauthorized" }, 401);
  try {
    const result = await db().query(
      `SELECT c.id,c.command_type,c.status,c.requested_at,c.delivered_at,c.delivery_attempts,
        c.acknowledged_at,c.completed_at,c.result,d.label,d.device_code
       FROM public.device_commands c
       JOIN public.devices d ON d.id=c.device_id
       ORDER BY c.requested_at DESC
       LIMIT 100`
    );
    return json({ commands: result.rows, refreshed_at: new Date().toISOString() });
  } catch (error) {
    console.error("trackcar_admin_command_history_failed", error);
    return json({ error: "Could not load command history" }, 500);
  }
}
