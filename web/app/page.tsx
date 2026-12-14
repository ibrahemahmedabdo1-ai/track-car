"use client";

import { useMemo, useState } from "react";

type Device = {
  id: string; label: string; device_code: string; vehicle_id: string | null; manufacturer: string | null; model: string | null;
  android_release: string | null; sdk_int: number | null; security_patch: string | null;
  root_state: string | null; enrollment_state: string | null; capabilities: Record<string, unknown> | null;
  agent_version: string | null; status: string; connection_state: string; last_seen_at: string | null;
  last_lat: number | null; last_lng: number | null; plate_number: string | null;
};
type Vehicle = {
  id: string; plate_number: string; label: string | null; driver_name: string | null;
  active: boolean; device_count: number;
};
type DeviceCommand = {
  id: string; command_type: string; status: string; requested_at: string; delivered_at: string | null;
  delivery_attempts: number; acknowledged_at: string | null; completed_at: string | null;
  result: Record<string, unknown> | null; label: string; device_code: string;
};
type InstallLink = {
  id: string; label: string | null; created_at: string; revoked_at: string | null;
  expires_at: string | null; max_uses: number | null; enrolled_devices: number;
};
const fmt = (v: string | null) => v ? new Date(v).toLocaleString() : "—";

export default function Home() {
  const [key, setKey] = useState("");
  const [fleetLabel, setFleetLabel] = useState("");
  const [createdUrl, setCreatedUrl] = useState("");
  const [createdId, setCreatedId] = useState("");
  const [devices, setDevices] = useState<Device[]>([]);
  const [links, setLinks] = useState<InstallLink[]>([]);
  const [commands, setCommands] = useState<DeviceCommand[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [vehiclePlate, setVehiclePlate] = useState("");
  const [vehicleLabel, setVehicleLabel] = useState("");
  const [driverName, setDriverName] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const visibleDevices = useMemo(() => devices.filter(d => {
    const q = query.trim().toLowerCase();
    const matches = !q || [d.label,d.device_code,d.manufacturer,d.model,d.plate_number].some(v => (v || "").toLowerCase().includes(q));
    const state = filter === "all" || (filter === "online" ? d.connection_state === "online" : filter === "offline" ? d.connection_state === "offline" : filter === "revoked" ? d.connection_state === "revoked" : d.root_state === "possible");
    return matches && state;
  }), [devices, query, filter]);

  async function api(path: string, init: RequestInit = {}) {
    const response = await fetch(path, { ...init, headers: { "x-admin-key": key, ...(init.headers || {}) }, cache: "no-store" });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Request failed");
    return data;
  }
  async function refresh() {
    if (!key) return;
    setBusy(true); setNotice("");
    try {
      const [fleet, inviteList, commandList, vehicleList] = await Promise.all([api("/api/admin/devices"), api("/api/admin/install-links"), api("/api/admin/commands"), api("/api/admin/vehicles")]);
      setDevices(fleet.devices || []); setLinks(inviteList.links || []); setCommands(commandList.commands || []); setVehicles(vehicleList.vehicles || []); setLoaded(true);
      setNotice("تم تحديث بيانات الأسطول وروابط التسجيل.");
    } catch (e) { setNotice(e instanceof Error ? e.message : "تعذر تحميل البيانات"); }
    finally { setBusy(false); }
  }
  async function createVehicle() {
    if (!vehiclePlate.trim()) { setNotice("أدخل رقم لوحة المركبة أولًا."); return; }
    setBusy(true); setNotice("");
    try {
      await api("/api/admin/vehicles", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ plate_number: vehiclePlate, label: vehicleLabel, driver_name: driverName }) });
      setVehiclePlate(""); setVehicleLabel(""); setDriverName("");
      await refresh(); setNotice("تم تسجيل المركبة.");
    } catch (e) { setNotice(e instanceof Error ? e.message : "تعذر تسجيل المركبة"); }
    finally { setBusy(false); }
  }

  async function assignVehicle(device: Device, vehicleId: string) {
    setBusy(true); setNotice("");
    try {
      await api("/api/admin/devices/" + device.id, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "assign_vehicle", vehicle_id: vehicleId || null }) });
      await refresh(); setNotice("تم تحديث ربط الجهاز بالمركبة.");
    } catch (e) { setNotice(e instanceof Error ? e.message : "تعذر ربط المركبة"); }
    finally { setBusy(false); }
  }

  async function createLink() {
    setBusy(true); setNotice("");
    try {
      const data = await api("/api/admin/install-links", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ label: fleetLabel.trim() || "Fleet vehicle installation" }) });
      setCreatedUrl(data.install_url); setCreatedId(data.invite_id); setFleetLabel("");
      const list = await api("/api/admin/install-links"); setLinks(list.links || []);
      setNotice("تم إنشاء رابط تسجيل جديد. الرابط صالح حتى تقوم بإلغائه.");
    } catch (e) { setNotice(e instanceof Error ? e.message : "تعذر إنشاء الرابط"); }
    finally { setBusy(false); }
  }
  async function revokeLink(id: string) {
    if (!window.confirm("إلغاء رابط التسجيل؟ الأجهزة المسجلة بالفعل ستظل موجودة.")) return;
    setBusy(true);
    try { await api("/api/admin/install-links", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ invite_id: id }) }); if (id === createdId) { setCreatedUrl(""); setCreatedId(""); } await refresh(); setNotice("تم إلغاء الرابط. الأجهزة المسجلة لم تتأثر."); }
    catch (e) { setNotice(e instanceof Error ? e.message : "تعذر إلغاء الرابط"); }
    finally { setBusy(false); }
  }
  async function sendCommand(device: Device, command: "request_location_sync" | "request_diagnostics") {
    setBusy(true); setNotice("");
    try {
      await api("/api/admin/devices/" + device.id + "/commands", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ command }) });
      const history = await api("/api/admin/commands"); setCommands(history.commands || []);
      setNotice(command === "request_location_sync" ? "تم إرسال طلب تحديث الموقع. ستظهر النتيجة في سجل الأوامر بعد استجابة التطبيق." : "تم إرسال طلب فحص الجهاز. ستظهر النتيجة في سجل الأوامر بعد استجابة التطبيق.");
    } catch (e) { setNotice(e instanceof Error ? e.message : "تعذر إرسال الأمر"); }
    finally { setBusy(false); }
  }

  async function revokeDevice(device: Device) {
    if (!window.confirm("إلغاء اعتماد هذا الجهاز؟ سيتوقف قبول رمزه للاتصال، ولن يُحذف سجل الجهاز أو بياناته.")) return;
    setBusy(true);
    try { await api("/api/admin/devices/" + device.id, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "revoke" }) }); await refresh(); setNotice("تم إلغاء اعتماد الجهاز مع الاحتفاظ بسجله."); }
    catch (e) { setNotice(e instanceof Error ? e.message : "تعذر إلغاء الجهاز"); }
    finally { setBusy(false); }
  }

  const online = devices.filter(d => d.connection_state === "online").length;
  const offline = devices.filter(d => d.connection_state === "offline").length;
  const revoked = devices.filter(d => d.connection_state === "revoked").length;
  const possibleRoot = devices.filter(d => d.root_state === "possible").length;

  return <main className="shell">
    <header className="top"><div><div className="brand">TRACK CAR / FLEET</div><h1>مركز إدارة الأسطول</h1><div className="muted">إدارة روابط التسجيل والأجهزة وحالة الاتصال والموقع</div></div><span className="tag">لوحة الإدارة</span></header>

    <section className="panel access">
      <div><h2>دخول المسؤول</h2><p className="muted small">مفتاح الإدارة محفوظ على الخادم فقط. لا تضعه في رابط أو ملف APK.</p></div>
      <div className="row"><input className="field admin-key" type="password" value={key} onChange={e=>setKey(e.target.value)} placeholder="TRACKCAR_ADMIN_KEY"/><button className="btn" disabled={!key || busy} onClick={refresh}>{busy ? "جارٍ التحميل…" : "دخول / تحديث"}</button></div>
    </section>

    {notice && <div className={notice.includes("تعذر") || notice.includes("غير مصرح") ? "error notice" : "success notice"}>{notice}</div>}

    <section className="stats">
      <div className="panel stat-card"><span className="muted">إجمالي الأجهزة</span><strong>{devices.length}</strong><small>الأجهزة المسجلة</small></div>
      <div className="panel stat-card"><span className="muted">متصل الآن</span><strong className="good">{online}</strong><small>نبضة خلال آخر 5 دقائق</small></div>
      <div className="panel stat-card"><span className="muted">غير متصل</span><strong>{offline}</strong><small>لا توجد نبضة حديثة</small></div>
      <div className="panel stat-card"><span className="muted">روابط فعالة</span><strong>{links.filter(x=>!x.revoked_at).length}</strong><small>قابلة للإلغاء</small></div>
    </section>

    <section className="panel section">
      <div className="section-head"><div><h2>إدارة المركبات</h2><p className="muted small">سجّل بيانات المركبة ثم اربط بها جهاز التتبع المسجل.</p></div><span className="tag">{vehicles.length} مركبة</span></div>
      <div className="row">
        <input className="field" value={vehiclePlate} onChange={e=>setVehiclePlate(e.target.value)} placeholder="رقم اللوحة *"/>
        <input className="field grow" value={vehicleLabel} onChange={e=>setVehicleLabel(e.target.value)} placeholder="اسم أو وصف المركبة"/>
        <input className="field grow" value={driverName} onChange={e=>setDriverName(e.target.value)} placeholder="اسم السائق (اختياري)"/>
        <button className="btn" disabled={!key || busy || !vehiclePlate.trim()} onClick={createVehicle}>تسجيل المركبة</button>
      </div>
      <div className="table-wrap"><table className="table"><thead><tr><th>اللوحة</th><th>الوصف</th><th>السائق</th><th>الأجهزة المرتبطة</th></tr></thead><tbody>{vehicles.map(v=><tr key={v.id}><td><b>{v.plate_number}</b></td><td>{v.label || "—"}</td><td>{v.driver_name || "—"}</td><td>{v.device_count}</td></tr>)}</tbody></table></div>
      {loaded && vehicles.length === 0 && <p className="muted">لم يتم تسجيل مركبات بعد.</p>}
    </section>

    <section className="panel section">
      <div className="section-head"><div><h2>إنشاء رابط تسجيل مركبة</h2><p className="muted small">الرابط يُنشأ من نفس الدومين الذي تستخدمه لفتح لوحة الإدارة.</p></div><span className="tag">متعدد الأجهزة</span></div>
      <div className="row"><input className="field grow" value={fleetLabel} onChange={e=>setFleetLabel(e.target.value)} placeholder="اسم الشركة أو الأسطول أو المركبة (اختياري)"/><button className="btn" disabled={!key || busy} onClick={createLink}>إنشاء رابط جديد</button></div>
      {createdUrl && <div className="created-link"><div className="muted small">رابط التسجيل الذي تم إنشاؤه</div><code dir="ltr">{createdUrl}</code><div className="row"><button className="btn secondary" onClick={()=>navigator.clipboard.writeText(createdUrl).then(()=>setNotice("تم نسخ الرابط."))}>نسخ الرابط</button><button className="btn secondary" disabled={busy} onClick={()=>revokeLink(createdId)}>إلغاء هذا الرابط</button></div></div>}
      <p className="muted small">كل جهاز يسجل بشكل مستقل ويحصل على رمز خاص. إلغاء الرابط يمنع تسجيل أجهزة جديدة، ولا يحذف الأجهزة المسجلة. الرابط لا يمنح صلاحيات Android تلقائيًا.</p>
    </section>

    <section className="panel section">
      <div className="section-head"><div><h2>روابط التسجيل</h2><p className="muted small">إدارة الروابط النشطة والملغاة وعدد الأجهزة التي سجلت بكل رابط.</p></div><button className="btn secondary" disabled={!key || busy} onClick={refresh}>تحديث</button></div>
      <div className="table-wrap"><table className="table"><thead><tr><th>الاسم</th><th>تاريخ الإنشاء</th><th>الأجهزة المسجلة</th><th>الحالة</th><th>الإجراء</th></tr></thead><tbody>{links.map(l=><tr key={l.id}><td><b>{l.label || "رابط أسطول"}</b><div className="muted tiny">{l.id}</div></td><td>{fmt(l.created_at)}</td><td>{l.enrolled_devices}</td><td><span className={l.revoked_at ? "pill danger" : "pill good"}>{l.revoked_at ? "ملغي" : "فعال"}</span></td><td>{l.revoked_at ? "—" : <button className="btn danger-btn" disabled={busy} onClick={()=>revokeLink(l.id)}>إلغاء</button>}</td></tr>)}</tbody></table></div>
      {loaded && links.length === 0 && <p className="muted">لا توجد روابط تسجيل حتى الآن.</p>}
    </section>

    <section className="panel section">
      <div className="section-head"><div><h2>الأجهزة والمركبات</h2><p className="muted small">كل الأجهزة المسجلة، مع آخر موقع وبيانات النظام وحالة Root المبدئية.</p></div><span className="muted small">{visibleDevices.length} نتيجة</span></div>
      <div className="filters"><input className="field search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="بحث بالاسم أو كود الجهاز أو اللوحة أو الموديل"/><select className="field filter" value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">كل الأجهزة</option><option value="online">متصل</option><option value="offline">غير متصل</option><option value="revoked">ملغي</option><option value="root">مؤشر Root محتمل</option></select></div>
      <div className="table-wrap"><table className="table devices"><thead><tr><th>الجهاز / السيارة</th><th>الاتصال</th><th>Android</th><th>Root</th><th>آخر ظهور</th><th>الموقع</th><th>إدارة الجهاز</th></tr></thead><tbody>{visibleDevices.map(d=><tr key={d.id}>
        <td><a className="link" href={"/devices/" + d.id}><b>{d.label}</b></a><div className="muted tiny">{d.manufacturer || "Android"} {d.model || ""} · {d.device_code}</div><div className="muted tiny">فتح ملف الجهاز</div><div className="muted tiny">{d.plate_number || "لم تُحدد لوحة"}</div></td>
        <td><span className={d.connection_state === "online" ? "pill good" : d.connection_state === "revoked" ? "pill danger" : "pill"}>{d.connection_state === "online" ? "متصل" : d.connection_state === "revoked" ? "ملغي" : "غير متصل"}</span></td>
        <td>{d.android_release || "—"} <span className="muted tiny">/ SDK {d.sdk_int ?? "—"}</span></td>
        <td>{d.root_state === "possible" ? "مؤشر محتمل" : d.root_state === "not_detected" ? "غير مكتشف" : "غير معروف"}</td>
        <td>{fmt(d.last_seen_at)}</td>
        <td>{d.last_lat != null && d.last_lng != null ? <a className="link" target="_blank" rel="noreferrer" href={"https://maps.google.com/?q="+d.last_lat+","+d.last_lng}>فتح الخريطة</a> : "لا يوجد موقع"}</td>
        <td><div className="actions"><select className="field vehicle-select" value={d.vehicle_id || ""} disabled={busy || d.connection_state==="revoked"} onChange={e=>assignVehicle(d,e.target.value)}><option value="">بدون ربط مركبة</option>{vehicles.filter(v=>v.active).map(v=><option key={v.id} value={v.id}>{v.plate_number}{v.label ? " · "+v.label : ""}</option>)}</select><button className="btn secondary mini" disabled={busy || d.connection_state==="revoked"} onClick={()=>sendCommand(d,"request_location_sync")}>تحديث الموقع</button><button className="btn secondary mini" disabled={busy || d.connection_state==="revoked"} onClick={()=>sendCommand(d,"request_diagnostics")}>فحص الجهاز</button><button className="btn danger-btn mini" disabled={busy || d.connection_state==="revoked"} onClick={()=>revokeDevice(d)}>إلغاء الاعتماد</button></div></td>
      </tr>)}</tbody></table></div>
      {loaded && visibleDevices.length === 0 && <p className="muted">لا توجد أجهزة مطابقة للبحث.</p>}
      <p className="muted small">إلغاء الاعتماد يمنع رمز الجهاز من الاتصال بالخادم مع الاحتفاظ بسجل الجهاز. لا تتضمن لوحة الإدارة تحكمًا خفيًا أو صلاحيات تتجاوز Android.</p>
    </section>

    <section className="panel section">
      <div className="section-head"><div><h2>سجل أوامر الأجهزة</h2><p className="muted small">آخر 100 أمر، مع حالة التسليم وعدد المحاولات ونتيجة التنفيذ.</p></div><button className="btn secondary" disabled={!key || busy} onClick={refresh}>تحديث السجل</button></div>
      <div className="table-wrap"><table className="table"><thead><tr><th>الجهاز</th><th>الأمر</th><th>الحالة</th><th>المحاولات</th><th>الوقت</th><th>النتيجة</th></tr></thead><tbody>{commands.map(c=><tr key={c.id}>
        <td><b>{c.label}</b><div className="muted tiny">{c.device_code}</div></td>
        <td>{c.command_type === "request_location_sync" ? "تحديث الموقع" : c.command_type === "request_diagnostics" ? "فحص الجهاز" : c.command_type}</td>
        <td><span className={c.status === "completed" ? "pill good" : c.status === "failed" || c.status === "expired" ? "pill danger" : "pill"}>{c.status === "queued" ? "في الانتظار" : c.status === "delivered" ? "تم التسليم" : c.status === "acknowledged" ? "تم الاستلام" : c.status === "completed" ? "مكتمل" : c.status === "failed" ? "فشل" : c.status === "expired" ? "انتهت المهلة" : c.status}</span></td>
        <td>{c.delivery_attempts}</td>
        <td>{fmt(c.requested_at)}</td>
        <td className="muted tiny">{String(c.result?.message || "—")}</td>
      </tr>)}</tbody></table></div>
      {loaded && commands.length === 0 && <p className="muted">لا توجد أوامر مسجلة حتى الآن.</p>}
    </section>

    <footer className="muted tiny footer">Track Car Fleet Control · سجل الأجهزة لا يُحذف عند إلغاء الاعتماد. يتم الاحتفاظ بسجل الأحداث للمراجعة والتدقيق.</footer>
  </main>;
}
