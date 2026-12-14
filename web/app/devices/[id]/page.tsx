"use client";

import { useState } from "react";

type Payload = {
  device: Record<string, any>;
  locations: Record<string, any>[];
  events: Record<string, any>[];
  commands: Record<string, any>[];
  consents: Record<string, any>[];
};

const fmt = (v: unknown) => v ? new Date(String(v)).toLocaleString() : "—";
const val = (v: unknown) => v === null || v === undefined || v === "" ? "—" : String(v);

export default function DeviceDetailsPage({ params }: { params: Promise<{ id: string }> }) {
  const [deviceId, setDeviceId] = useState("");
  const [key, setKey] = useState("");
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    setBusy(true); setError("");
    try {
      const id = deviceId || (await params).id;
      setDeviceId(id);
      const response = await fetch("/api/admin/devices/" + id, {
        headers: { "x-admin-key": key },
        cache: "no-store"
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "تعذر تحميل بيانات الجهاز");
      setData(body);
    } catch (e) {
      setError(e instanceof Error ? e.message : "حدث خطأ أثناء تحميل الجهاز");
    } finally { setBusy(false); }
  }

  return <main className="shell" dir="rtl">
    <header className="top">
      <div><div className="brand">TRACK CAR / DEVICE</div><h1>ملف الجهاز المستقل</h1><div className="muted">بيانات هذا الجهاز فقط؛ لا يتم خلط المواقع أو الأوامر مع أجهزة أخرى.</div></div>
      <a className="btn secondary" href="/">العودة إلى الأسطول</a>
    </header>
    <section className="panel section">
      <h2>دخول المسؤول</h2>
      <div className="row">
        <input className="field grow" type="password" value={key} onChange={e=>setKey(e.target.value)} placeholder="مفتاح الإدارة"/>
        <button className="btn" disabled={!key || busy} onClick={load}>{busy ? "جارٍ التحميل…" : "تحميل ملف الجهاز"}</button>
      </div>
      {error && <p className="error notice">{error}</p>}
    </section>
    {data && <>
      <section className="stats">
        <div className="panel stat-card"><span className="muted">حالة الاتصال</span><strong>{data.device.connection_state === "online" ? "متصل" : data.device.connection_state === "revoked" ? "ملغي" : "غير متصل"}</strong><small>{fmt(data.device.last_seen_at)}</small></div>
        <div className="panel stat-card"><span className="muted">آخر موقع</span><strong>{data.device.last_lat == null ? "—" : Number(data.device.last_lat).toFixed(5)+", "+Number(data.device.last_lng).toFixed(5)}</strong><small>{fmt(data.device.last_seen_at)}</small></div>
        <div className="panel stat-card"><span className="muted">البطارية</span><strong>{data.device.battery_percent == null ? "—" : data.device.battery_percent+"%"}</strong><small>آخر قراءة مسجلة</small></div>
        <div className="panel stat-card"><span className="muted">Root</span><strong>{val(data.device.root_state)}</strong><small>مؤشر تقريبي وليس إثباتًا قاطعًا</small></div>
      </section>
      <section className="panel section">
        <h2>معلومات الجهاز</h2>
        <div className="table-wrap"><table className="table"><tbody>
          {Object.entries({
            "معرّف الجهاز":data.device.id,"كود الجهاز":data.device.device_code,"الاسم":data.device.label,
            "الشركة":data.device.manufacturer,"الموديل":data.device.model,"Codename":data.device.device_codename,
            "Android":data.device.android_release,"SDK":data.device.sdk_int,"Security patch":data.device.security_patch,
            "Agent version":data.device.agent_version,"حالة التسجيل":data.device.enrollment_state,"الحالة":data.device.status,
            "السيارة":data.device.plate_number,"السائق":data.device.driver_name,"تاريخ التسجيل":fmt(data.device.created_at),
            "آخر تحديث":fmt(data.device.updated_at)
          }).map(([k,v])=><tr key={k}><th>{k}</th><td>{val(v)}</td></tr>)}
        </tbody></table></div>
      </section>
      <section className="panel section">
        <h2>قدرات الجهاز والصلاحيات</h2>
        <pre dir="ltr" style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{JSON.stringify(data.device.capabilities || {},null,2)}</pre>
      </section>
      <section className="panel section">
        <h2>آخر 100 موقع لهذا الجهاز فقط</h2>
        <div className="table-wrap"><table className="table"><thead><tr><th>التاريخ</th><th>خط العرض</th><th>خط الطول</th><th>الدقة</th><th>السرعة</th><th>الخريطة</th></tr></thead><tbody>
          {data.locations.map(x=><tr key={x.id}><td>{fmt(x.recorded_at)}</td><td>{x.latitude}</td><td>{x.longitude}</td><td>{x.accuracy_m ?? "—"} m</td><td>{x.speed_kmh ?? "—"} km/h</td><td><a className="link" target="_blank" rel="noreferrer" href={"https://maps.google.com/?q="+x.latitude+","+x.longitude}>فتح</a></td></tr>)}
        </tbody></table></div>
        {!data.locations.length && <p className="muted">لا توجد مواقع مسجلة لهذا الجهاز.</p>}
      </section>
      <section className="panel section">
        <h2>سجل الأوامر الخاص بالجهاز</h2>
        <div className="table-wrap"><table className="table"><thead><tr><th>الأمر</th><th>الحالة</th><th>المحاولات</th><th>الطلب</th><th>الإنجاز</th><th>النتيجة</th></tr></thead><tbody>
          {data.commands.map(x=><tr key={x.id}><td>{x.command_type}</td><td>{x.status}</td><td>{x.delivery_attempts}</td><td>{fmt(x.requested_at)}</td><td>{fmt(x.completed_at)}</td><td>{val(x.result?.message)}</td></tr>)}
        </tbody></table></div>
        {!data.commands.length && <p className="muted">لا توجد أوامر لهذا الجهاز.</p>}
      </section>
      <section className="panel section">
        <h2>سجل الأحداث والموافقات</h2>
        <div className="table-wrap"><table className="table"><thead><tr><th>النوع</th><th>التاريخ</th><th>التفاصيل</th></tr></thead><tbody>
          {data.events.map(x=><tr key={x.id}><td>{x.event_type}</td><td>{fmt(x.created_at)}</td><td><code>{JSON.stringify(x.event_payload)}</code></td></tr>)}
        </tbody></table></div>
        <div className="table-wrap"><table className="table"><thead><tr><th>الموافقة</th><th>الحالة</th><th>التاريخ</th><th>الإلغاء</th></tr></thead><tbody>
          {data.consents.map(x=><tr key={x.id}><td>{x.consent_type} / {x.consent_version}</td><td>{x.granted ? "ممنوحة" : "غير ممنوحة"}</td><td>{fmt(x.recorded_at)}</td><td>{fmt(x.revoked_at)}</td></tr>)}
        </tbody></table></div>
      </section>
    </>}
  </main>;
}
