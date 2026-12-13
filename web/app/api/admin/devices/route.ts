import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { adminAuthorized, json } from "@/lib/security";
export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  if (!adminAuthorized(req)) return json({ error: "Unauthorized" }, 401);
  try {
    const result = await db().query(
      `SELECT d.id,d.device_code,d.label,d.status,d.vehicle_id,d.manufacturer,d.model,d.android_release,d.sdk_int,
        d.security_patch,d.root_state,d.enrollment_state,d.capabilities,d.agent_version,
        d.last_seen_at,d.last_lat,d.last_lng,d.updated_at,v.plate_number,
        CASE WHEN d.last_seen_at >= now()-interval '5 minutes' AND d.status <> 'revoked' THEN 'online'
             WHEN d.status='revoked' THEN 'revoked'
             ELSE 'offline' END AS connection_state
       FROM public.devices d
       LEFT JOIN public.vehicles v ON v.id=d.vehicle_id
       ORDER BY d.last_seen_at DESC NULLS LAST,d.created_at DESC
       LIMIT 500`
    );
    return json({ devices: result.rows, refreshed_at: new Date().toISOString() });
  } catch (error) {
    console.error("trackcar_admin_devices_list_failed", error);
    return json({ error: "Could not load devices" }, 500);
  }
}
