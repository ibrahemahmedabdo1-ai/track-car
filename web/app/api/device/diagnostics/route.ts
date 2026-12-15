import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { deviceFromRequest, json } from "@/lib/security";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const device = await deviceFromRequest(req);
  if (!device) return json({ error: "Unauthorized device" }, 401);
  let body: any = {};
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400); }

  const info = body.device_info && typeof body.device_info === "object" ? body.device_info : {};
  const capabilities = info.capabilities && typeof info.capabilities === "object" ? info.capabilities : {};
  const rootState = ["possible", "not_detected"].includes(String(info.root_state))
    ? String(info.root_state) : "unknown";
  const safeInfo = {
    manufacturer: String(info.manufacturer || "").slice(0, 120),
    model: String(info.model || "").slice(0, 120),
    android_release: String(info.android_release || "").slice(0, 40),
    sdk_int: Number.isInteger(Number(info.sdk_int)) ? Number(info.sdk_int) : null,
    security_patch: String(info.security_patch || "").slice(0, 40),
    build_fingerprint: String(info.build_fingerprint || "").slice(0, 300),
    cpu_abis: Array.isArray(info.cpu_abis) ? info.cpu_abis.slice(0, 8).map((x: unknown) => String(x).slice(0, 40)) : [],
    agent_version: String(info.agent_version || "").slice(0, 40),
    root_state: rootState,
    capabilities
  };
  if (JSON.stringify(safeInfo).length > 12000) return json({ error: "Diagnostics payload is too large" }, 413);

  const client = await db().connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `UPDATE public.devices SET
        manufacturer=COALESCE(NULLIF($2,''),manufacturer),
        model=COALESCE(NULLIF($3,''),model),
        android_release=COALESCE(NULLIF($4,''),android_release),
        sdk_int=COALESCE($5,sdk_int),
        security_patch=COALESCE(NULLIF($6,''),security_patch),
        build_fingerprint=COALESCE(NULLIF($7,''),build_fingerprint),
        cpu_abis=CASE WHEN jsonb_array_length($8::jsonb)>0 THEN $8::jsonb ELSE cpu_abis END,
        agent_version=COALESCE(NULLIF($9,''),agent_version),
        root_state=$10,capabilities=$11::jsonb,updated_at=now()
       WHERE id=$1`,
      [device.id,safeInfo.manufacturer,safeInfo.model,safeInfo.android_release,safeInfo.sdk_int,
       safeInfo.security_patch,safeInfo.build_fingerprint,JSON.stringify(safeInfo.cpu_abis),safeInfo.agent_version,rootState,JSON.stringify(capabilities)]
    );
    await client.query(
      "INSERT INTO public.device_events(device_id,event_type,event_payload) VALUES($1,'device_diagnostics_received',$2::jsonb)",
      [device.id, JSON.stringify(safeInfo)]
    );
    await client.query("COMMIT");
    return json({ ok: true, received_at: new Date().toISOString() });
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("trackcar_device_diagnostics_failed", error);
    return json({ error: "Could not save device diagnostics" }, 500);
  } finally {
    client.release();
  }
}
