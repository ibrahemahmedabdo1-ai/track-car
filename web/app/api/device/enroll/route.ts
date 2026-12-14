import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { json, randomToken, sha256 } from "@/lib/security";
export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  let b: any = {};
  try { b = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400); }

  const code = String(b.pairing_code || "").trim();
  const label = String(b.device_label || "").trim().slice(0, 120);
  const info = b.device_info && typeof b.device_info === "object" ? b.device_info : {};
  const installationId = String(b.installation_id || "").trim();
  const suppliedToken = String(b.device_token || "").trim();
  const hasIdempotency = Boolean(installationId || suppliedToken);
  if (hasIdempotency && (!/^[0-9a-f-]{36}$/i.test(installationId) || !/^[A-Za-z0-9_-]{40,64}$/.test(suppliedToken))) {
    return json({ error: "A valid installation ID and persistent device token are required together" }, 400);
  }
  if (code.length < 20 || !label) return json({ error: "A valid pairing code and device label are required" }, 400);
  if (b.location_consent !== true) return json({ error: "Location consent is required before enrollment" }, 403);

  const capabilities = info.capabilities && typeof info.capabilities === "object" ? info.capabilities : {};
  const reportedRootState = ["possible", "not_detected"].includes(String(info.root_state))
    ? String(info.root_state) : "unknown";

  const client = await db().connect();
  try {
    await client.query("BEGIN");
    if (hasIdempotency) {
      const existing = await client.query(
        "SELECT id,device_code,api_token_hash,status FROM public.devices WHERE installation_id=$1 FOR UPDATE",
        [installationId]
      );
      if (existing.rowCount) {
        const row = existing.rows[0];
        if (row.status === "revoked" || row.api_token_hash !== sha256(suppliedToken)) {
          await client.query("ROLLBACK");
          return json({ error: "This app installation is already registered or revoked. Contact the fleet administrator." }, 409);
        }
        await client.query("COMMIT");
        return json({
          device_id: row.id,
          device_code: row.device_code,
          device_token: suppliedToken,
          already_enrolled: true,
          api_base_url: process.env.NEXT_PUBLIC_API_BASE_URL || ""
        });
      }
    }

    const invite = await client.query(
      "UPDATE public.pairing_invites SET used_count=CASE WHEN max_uses IS NULL THEN used_count ELSE used_count+1 END WHERE token_hash=$1 AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>now()) AND (max_uses IS NULL OR used_count<max_uses) RETURNING id,label",
      [sha256(code)]
    );
    if (!invite.rowCount) {
      await client.query("ROLLBACK");
      return json({ error: "Pairing code is invalid, expired, revoked or already used" }, 400);
    }

    const token = hasIdempotency ? suppliedToken : randomToken(32);
    const deviceCode = "TC-" + randomToken(5).toUpperCase();
    const inviteLabel = String(invite.rows[0].label || "").trim();
    const manufacturer = String(info.manufacturer || "Unknown").slice(0, 120);
    const model = String(info.model || "Unknown").slice(0, 120);
    const result = await client.query(
      "INSERT INTO public.devices(installation_id,device_code,label,platform,status,api_token_hash,manufacturer,model,device_codename,android_release,sdk_int,build_fingerprint,security_patch,cpu_abis,agent_version,capabilities,root_state,enrollment_state,consent_at,last_seen_at) VALUES($1,$2,$3,'android','online',$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13,$14::jsonb,$15,'enrolled',now(),now()) RETURNING id,device_code",
      [
        hasIdempotency ? installationId : null,
        deviceCode,
        label,
        sha256(token),
        manufacturer,
        model,
        String(info.codename || "").slice(0, 120),
        String(info.android_release || "").slice(0, 40),
        Number(info.sdk_int) || null,
        String(info.build_fingerprint || "").slice(0, 300),
        String(info.security_patch || "").slice(0, 40),
        JSON.stringify(Array.isArray(info.cpu_abis) ? info.cpu_abis.slice(0, 8) : []),
        String(info.agent_version || "1.0.0").slice(0, 40),
        JSON.stringify(capabilities),
        reportedRootState
      ]
    );
    await client.query(
      "INSERT INTO public.device_consents(device_id,consent_type,consent_version,granted,notice_text) VALUES($1,'location','1.1',true,$2)",
      [result.rows[0].id, "The vehicle device user approved location sharing in Track Car before enrollment."]
    );
    await client.query(
      "INSERT INTO public.device_events(device_id,event_type,event_payload) VALUES($1,'device_enrolled',$2::jsonb)",
      [result.rows[0].id, JSON.stringify({
        manufacturer, model, android_release: info.android_release || null,
        invite_id: invite.rows[0].id, invite_label: inviteLabel || null,
        capabilities_reported: Object.keys(capabilities).length > 0,
        root_state: reportedRootState, idempotent_installation: hasIdempotency
      })]
    );
    await client.query("COMMIT");
    return json({
      device_id: result.rows[0].id,
      device_code: result.rows[0].device_code,
      device_token: token,
      already_enrolled: false,
      api_base_url: process.env.NEXT_PUBLIC_API_BASE_URL || ""
    });
  } catch (e) {
    await client.query("ROLLBACK");
    console.error("trackcar_device_enrollment_failed", e);
    return json({ error: "Enrollment failed" }, 500);
  } finally {
    client.release();
  }
}
