import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { adminAuthorized, json } from "@/lib/security";

export const runtime = "nodejs";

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
