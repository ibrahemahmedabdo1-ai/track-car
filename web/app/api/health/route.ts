import { db } from "@/lib/db";
import { json } from "@/lib/security";
export const runtime = "nodejs";
export async function GET() {
  try { await db().query("SELECT 1"); return json({ok:true,service:"track-car-api",database:"connected",admin_auth_configured:Boolean(process.env.TRACKCAR_ADMIN_KEY),time:new Date().toISOString()}); }
  catch { return json({ok:false,service:"track-car-api",database:"unavailable"},503); }
}