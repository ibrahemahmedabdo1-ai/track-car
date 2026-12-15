import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { adminAuthorized, json } from "@/lib/security";

export const runtime = "nodejs";

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  if (!adminAuthorized(req)) return json({ error: "Unauthorized" }, 401);
  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: "Invalid device ID" }, 400);
  try {
    const device = await db().query(
      `SELECT d.id,d.device_code,d.label,d.platform,d.status,d.vehicle_id,d.manufacturer,d.model,
        d.device_codename,d.android_release,d.sdk_int,d.build_fingerprint,d.security_patch,d.cpu_abis,
        d.root_state,d.root_manager,d.installer_version,d.agent_version,d.capabilities,d.enrollment_state,
        d.consent_at,d.last_seen_at,d.last_lat,d.last_lng,d.battery_percent,d.created_at,d.updated_at,
        v.plate_number,v.label AS vehicle_label,v.driver_name,
        CASE WHEN d.last_seen_at >= now()-interval '5 minutes' AND d.status <> 'revoked' THEN 'online'
             WHEN d.status='revoked' THEN 'revoked' ELSE 'offline' END AS connection_state
       FROM public.devices d LEFT JOIN public.vehicles v ON v.id=d.vehicle_id
       WHERE d.id=$1 LIMIT 1`,
      [id]
    );
    if (!device.rowCount) return json({ error: "Device not found" }, 404);
    const [locations, events, commands, consents] = await Promise.all([
      db().query("SELECT id,latitude,longitude,accuracy_m,speed_kmh,recorded_at FROM public.locations WHERE device_id=$1 ORDER BY recorded_at DESC LIMIT 100", [id]),
      db().query("SELECT id,event_type,event_payload,created_at FROM public.device_events WHERE device_id=$1 ORDER BY created_at DESC LIMIT 100", [id]),
      db().query("SELECT id,command_type,status,requested_at,delivered_at,acknowledged_at,completed_at,delivery_attempts,result FROM public.device_commands WHERE device_id=$1 ORDER BY requested_at DESC LIMIT 100", [id]),
      db().query("SELECT id,consent_type,consent_version,granted,notice_text,recorded_at,revoked_at FROM public.device_consents WHERE device_id=$1 ORDER BY recorded_at DESC LIMIT 20", [id])
    ]);
    return json({ device: device.rows[0], locations: locations.rows, events: events.rows, commands: commands.rows, consents: consents.rows });
  } catch (error) {
    console.error("trackcar_admin_device_detail_failed", error);
    return json({ error: "Could not load device details" }, 500);
  }
}

export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  if (!adminAuthorized(req)) return json({ error: "Unauthorized" }, 401);
  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: "Invalid device ID" }, 400);
  let body: any = {};
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400); }

  if (body.action === "assign_vehicle") {
    const vehicleId = String(body.vehicle_id || "").trim();
    if (vehicleId && !/^[0-9a-f-]{36}$/i.test(vehicleId)) return json({ error: "Invalid vehicle ID" }, 400);
    const client = await db().connect();
    try {
      await client.query("BEGIN");
      if (vehicleId) {
        const vehicle = await client.query("SELECT id FROM public.vehicles WHERE id=$1 AND active=true", [vehicleId]);
        if (!vehicle.rowCount) {
          await client.query("ROLLBACK");
          return json({ error: "Active vehicle not found" }, 404);
        }
      }
      const result = await client.query(
        "UPDATE public.devices SET vehicle_id=$2::uuid,updated_at=now() WHERE id=$1 AND status <> 'revoked' RETURNING id,device_code,label,vehicle_id",
        [id, vehicleId || null]
      );
      if (!result.rowCount) {
        await client.query("ROLLBACK");
        return json({ error: "Device not found or revoked" }, 404);
      }
      await client.query(
        "INSERT INTO public.device_events(device_id,event_type,event_payload) VALUES($1,'device_vehicle_assigned',$2::jsonb)",
        [id, JSON.stringify({ vehicle_id: vehicleId || null, source: "fleet_admin_console" })]
      );
      await client.query("COMMIT");
      return json({ assigned: true, device: result.rows[0] });
    } catch (error) {
      await client.query("ROLLBACK");
      console.error("trackcar_device_vehicle_assignment_failed", error);
      return json({ error: "Could not assign vehicle" }, 500);
    } finally {
      client.release();
    }
  }

  if (body.action !== "revoke") return json({ error: "Unsupported device action" }, 400);
  const client = await db().connect();
  try {
    await client.query("BEGIN");
    const result = await client.query(
      "UPDATE public.devices SET status='revoked',enrollment_state='revoked',updated_at=now() WHERE id=$1 AND status <> 'revoked' RETURNING id,device_code,label",
      [id]
    );
    if (!result.rowCount) {
      await client.query("ROLLBACK");
      return json({ error: "Device not found or already revoked" }, 404);
    }
    await client.query(
      "INSERT INTO public.device_events(device_id,event_type,event_payload) VALUES($1,'device_revoked_by_admin',$2::jsonb)",
      [id, JSON.stringify({ source: "fleet_admin_console" })]
    );
    await client.query("COMMIT");
    return json({ revoked: true, device: result.rows[0] });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("trackcar_admin_device_revoke_failed", error);
    return json({ error: "Could not revoke device" }, 500);
  } finally { client.release(); }
}
