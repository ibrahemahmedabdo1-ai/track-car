"use client";
import { use, useEffect, useState } from "react";

const APK_URL = "https://github.com/ibrahemahmedabdo1-ai/track-car/releases/download/track-car-android-test-c64665a0e1f06d5b95f576f5fcac916181f399c8/TrackCar.apk";

export default function InstallPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const [state, setState] = useState<"loading"|"valid"|"invalid">("loading");
  const [message, setMessage] = useState("Checking your secure installation invitation…");
  useEffect(() => {
    let launchTimer: number | undefined;
    fetch("/api/install/" + encodeURIComponent(token), { cache: "no-store" })
      .then(async r => {
        const d = await r.json();
        if (!r.ok || !d.valid) throw new Error(d.error || "Invitation is not valid");
        setState("valid");
        const usage = d.multi_device ? "This link can enroll multiple separate devices." : "This link allows one successful device enrollment.";
        const expiry = d.expires_at ? "It expires at " + new Date(d.expires_at).toLocaleString() + "." : "It remains active until the fleet administrator revokes it.";
        const isAndroid = /Android/i.test(navigator.userAgent);
        setMessage(isAndroid
          ? "Invitation verified. Opening Track Car directly… If the app does not open, use the Open / Link this device button below. " + usage + " " + expiry
          : "Invitation verified. Open this link on the Android phone that has Track Car installed. " + usage + " " + expiry);
        if (isAndroid) {
          // The installed app already handles trackcar://install/<64-char invite token>.
          // This is an enrollment-only invite, never an administrator credential.
          launchTimer = window.setTimeout(() => {
            window.location.assign("trackcar://install/" + encodeURIComponent(token));
          }, 450);
        }
      })
      .catch(e => {
        setState("invalid");
        setMessage(e instanceof Error ? e.message : "Could not validate invitation");
      });
    return () => { if (launchTimer !== undefined) window.clearTimeout(launchTimer); };
  }, [token]);
  return <main className="shell" style={{maxWidth:620}}>
    <div className="brand">TRACK CAR</div>
    <section className="panel" style={{marginTop:28}}>
      <h1>Link this vehicle</h1>
      <p className="muted">{message}</p>
      {state === "valid" && <>
        <a className="btn secondary" style={{display:"inline-block",textDecoration:"none",marginTop:12}} href={"trackcar://install/" + encodeURIComponent(token)}>Open / Link this device</a>
        <p className="small" style={{color:"#f5c66b"}}>If Track Car is not installed yet, download the test APK below. Android will ask you to confirm installation.</p>
        <a className="btn" style={{display:"inline-block",textDecoration:"none",marginTop:8}} href={APK_URL} rel="noreferrer" referrerPolicy="no-referrer">Download Track Car test APK</a>
        <p className="small" style={{color:"#f5c66b"}}>Test build only: this APK is debug-signed, not a production release. A company-owned release signing key is required before distributing production updates.</p>
        <p className="muted small">Track Car opens with this invitation already filled in. The driver only needs to approve location sharing and the Android permission prompts. No pairing code or administrator key is entered.</p>
        <p className="muted small">Each successful enrollment creates a separate device record. The invitation limits and expiry shown above are enforced by the server; the fleet administrator can revoke the link at any time.</p>
      </>}
      {state === "loading" && <p className="tag">Validating</p>}
      {state === "invalid" && <p className="error">Ask your fleet administrator to create or reactivate an installation link.</p>}
    </section>
  </main>;
}
