import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { deviceFromRequest, json } from "@/lib/security";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const device = await deviceFromRequest(req);
  if (!device) return json({ error: "Unauthorized device" }, 401);

  const client = await db().connect();
  try {
    await client.query("BEGIN");
    await client.query(
      "UPDATE public.device_commands SET status='expired' WHERE device_id=$1 AND status IN ('queued','delivered') AND expires_at<=now()",
      [device.id]
    );
    const result = await client.query(
      `WITH candidates AS (
         SELECT id FROM public.device_commands
         WHERE device_id=$1 AND expires_at>now()
           AND (status='queued' OR (status='delivered' AND (delivered_at IS NULL OR delivered_at < now()-interval '90 seconds')))
         ORDER BY requested_at ASC
         LIMIT 20 FOR UPDATE SKIP LOCKED
       )
       UPDATE public.device_commands c
       SET status='delivered', delivered_at=now(), delivery_attempts=delivery_attempts+1
       FROM candidates x WHERE c.id=x.id
       RETURNING c.id,c.command_type,c.payload,c.expires_at,c.delivery_attempts`,
      [device.id]
    );
    await client.query("COMMIT");
    return json({ commands: result.rows, server_time: new Date().toISOString() });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("trackcar_device_command_poll_failed", error);
    return json({ error: "Could not fetch commands" }, 500);
  } finally {
    client.release();
  }
}

export async function POST(req: NextRequest) {
  const device = await deviceFromRequest(req);
  if (!device) return json({ error: "Unauthorized device" }, 401);
  let body: any = {};
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400); }

  const id = String(body.command_id || "");
  const status = String(body.status || "");
  if (!/^[0-9a-f-]{36}$/i.test(id) || !["acknowledged", "completed", "failed"].includes(status)) {
    return json({ error: "A valid command_id and command status are required" }, 400);
  }
  const resultPayload = body.result && typeof body.result === "object" ? body.result : {};
  if (JSON.stringify(resultPayload).length > 8000) return json({ error: "Command result is too large" }, 413);

  const client = await db().connect();
  try {
    await client.query("BEGIN");
    const updated = await client.query(
      `UPDATE public.device_commands
       SET status=$3,
           acknowledged_at=CASE WHEN $3='acknowledged' THEN COALESCE(acknowledged_at,now()) ELSE acknowledged_at END,
           completed_at=CASE WHEN $3 IN ('completed','failed') THEN now() ELSE completed_at END,
           result=$4::jsonb
       WHERE id=$1 AND device_id=$2 AND status IN ('delivered','acknowledged')
         AND expires_at>now()
       RETURNING id,command_type,status`,
      [id, device.id, status, JSON.stringify(resultPayload)]
    );
    if (!updated.rowCount) {
      await client.query("ROLLBACK");
      return json({ error: "Command not found, expired or no longer active" }, 404);
    }
    await client.query(
      "INSERT INTO public.device_events(device_id,event_type,event_payload) VALUES($1,'device_command_updated',$2::jsonb)",
      [device.id, JSON.stringify({ command_id: id, command_type: updated.rows[0].command_type, status })]
    );
    await client.query("COMMIT");
    return json({ ok: true, command: updated.rows[0] });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("trackcar_device_command_update_failed", error);
    return json({ error: "Command update failed" }, 500);
  } finally {
    client.release();
  }
}
