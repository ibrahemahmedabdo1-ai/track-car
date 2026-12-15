import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { adminAuthorized, json } from "@/lib/security";

export const runtime = "nodejs";
const ALLOWED = new Set(["request_location_sync", "request_diagnostics"]);

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  if (!adminAuthorized(req)) return json({ error: "Unauthorized" }, 401);
  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: "Invalid device ID" }, 400);
  let body: any = {};
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
  const command = String(body.command || "");
  if (!ALLOWED.has(command)) return json({ error: "Unsupported command. Only location sync and diagnostics are available." }, 400);

  const client = await db().connect();
  try {
    await client.query("BEGIN");
    const result = await client.query(
      `INSERT INTO public.device_commands(device_id,command_type,payload,expires_at)
       SELECT id,$2,$3::jsonb,now()+interval '10 minutes'
       FROM public.devices WHERE id=$1 AND status <> 'revoked'
       RETURNING id,command_type,status,requested_at,expires_at`,
      [id, command, JSON.stringify({ requested_from: "fleet_admin_console" })]
    );
    if (!result.rowCount) {
      await client.query("ROLLBACK");
      return json({ error: "Device not found or revoked" }, 404);
    }
    await client.query(
      "INSERT INTO public.device_events(device_id,event_type,event_payload) VALUES($1,'admin_command_queued',$2::jsonb)",
      [id, JSON.stringify({ command_id: result.rows[0].id, command_type: command })]
    );
    await client.query("COMMIT");
    return json({ command: result.rows[0] }, 201);
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("trackcar_admin_command_failed", error);
    return json({ error: "Could not queue device command" }, 500);
  } finally {
    client.release();
  }
}
