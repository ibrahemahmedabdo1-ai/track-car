import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { adminAuthorized, json } from "@/lib/security";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  if (!adminAuthorized(req)) return json({ error: "Unauthorized" }, 401);
  try {
    const result = await db().query(
      `SELECT v.id,v.plate_number,v.label,v.driver_name,v.active,v.created_at,
        COUNT(d.id)::int AS device_count
       FROM public.vehicles v
       LEFT JOIN public.devices d ON d.vehicle_id=v.id
       GROUP BY v.id
       ORDER BY v.created_at DESC
       LIMIT 500`
    );
    return json({ vehicles: result.rows });
  } catch (error) {
    console.error("trackcar_admin_vehicles_list_failed", error);
    return json({ error: "Could not load vehicles" }, 500);
  }
}

export async function POST(req: NextRequest) {
  if (!adminAuthorized(req)) return json({ error: "Unauthorized" }, 401);
  let body: any = {};
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
  const plate = String(body.plate_number || "").trim().toUpperCase().slice(0, 40);
  const label = String(body.label || "").trim().slice(0, 120);
  const driver = String(body.driver_name || "").trim().slice(0, 120);
  if (!plate) return json({ error: "Vehicle plate number is required" }, 400);
  try {
    const result = await db().query(
      "INSERT INTO public.vehicles(plate_number,label,driver_name,active) VALUES($1,$2,$3,true) RETURNING id,plate_number,label,driver_name,active,created_at",
      [plate,label || null,driver || null]
    );
    return json({ vehicle: result.rows[0] }, 201);
  } catch (error: any) {
    if (error?.code === "23505") return json({ error: "A vehicle with this plate number already exists" }, 409);
    console.error("trackcar_admin_vehicle_create_failed", error);
    return json({ error: "Could not create vehicle" }, 500);
  }
}
