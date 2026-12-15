# Autonomous Enrollment v1

## Goal

Reduce Track Car vehicle enrollment to one fleet invitation link, automatic app-to-agent routing, automatic device discovery, accurate capability reporting, and the few Android system approvals that cannot be delegated to an ordinary application.

This implementation does not attempt to obtain root, exploit Android vulnerabilities, silently install packages, hide location collection, or bypass operating-system permission dialogs.

## Employee flow

1. The administrator creates a reusable, revocable invitation in the Track Car dashboard.
2. The employee opens the invitation page. The page validates the token with the server.
3. Android requires confirmation in its package installer when the APK is installed. The website cannot silently install an APK.
4. After installation, the employee returns to the invitation page and taps **Open Track Car**.
5. The unified app recognizes the 64-character invitation token and opens Vehicle Agent directly, skipping the workspace chooser.
6. The invitation is prefilled and read-only. The employee taps one explicit **I authorize location sharing — continue** action. That is the in-app consent event; no separate checkbox is used.
7. The Agent requests foreground location and, where required, notification permission. On Android 10 it requests background location; on Android 11+ it opens the app settings page so the employee can select **Allow all the time**.
8. Only after the required background permission is granted does the Agent submit enrollment. The backend validates the invitation, creates a unique device record and token, records the consent event, and returns the device credential.
9. The Agent starts its visible location foreground service. The service sends heartbeats even when GPS has no fresh fix, uploads GPS points with the actual fix time, flushes queued samples when connectivity returns, and polls the allowlisted device-command queue.

## Automatic device diagnostics

At enrollment, the Agent reports:
- Manufacturer, model, Android release, SDK, build fingerprint, security patch, and supported CPU ABIs.
- Fine/coarse/background location permission state.
- Notification permission state.
- Battery-optimization exemption state.
- Read-only filesystem indicators that may suggest Root.

The Root indicator is deliberately labelled as a heuristic. A missing su/Magisk path does not prove that a device is not rooted, and a visible path does not prove that usable Root access is granted. This report must not be used as a security boundary.

## Server behavior

- The invitation token is validated against its SHA-256 hash.
- Device tokens remain unique per enrollment; only the hash is stored.
- Device capability data and Root diagnostic state are stored with the device record.
- The consent event records that the user approved location sharing in the Agent.
- Invitation revocation blocks future enrollment; it does not silently remove existing device records.

## Known Android boundaries

- An ordinary website or application cannot silently install its own APK. Android's package installer and user-controlled unknown-app install permission remain in the flow.
- The app cannot grant itself runtime, background-location, notification, accessibility, Device Owner, or Root privileges.
- Android 11+ requires the user to grant background location through system settings.
- Foreground GPS collection must remain visible through Android's foreground-service notification.
- Battery restrictions and reboot behavior vary by manufacturer and vehicle head unit.
- A web link can automate validation, device routing, and token handoff, but cannot replace protected Android installation and permission approvals.
- Fully managed / Device Owner provisioning is a separate setup path for eligible company-owned devices. It is not activated by simply opening an ordinary web URL, and must be evaluated per device/OEM before adoption.

## Android App Links

The unified Android manifest now declares HTTPS installation-link handling for:
- `fleet.otpprovider.com/install/<token>`
- `track-car-platform-git-main-otpprovider.vercel.app/install/<token>`

This declaration alone does not prove Android will automatically open the app. Before relying on verified App Links, host a valid `/.well-known/assetlinks.json` on each domain containing the exact Android package name (`com.trackcar.app`) and SHA-256 fingerprint of the official release signing certificate. The release signing key is not yet configured, so App Link verification and automatic browser-to-app handoff remain unverified. Until then, the web install page must retain a clear manual **Open Track Car** fallback.

## Acceptance checks before deployment

1. Build the unified APK on this branch.
2. Test a cold-start `trackcar://install/<token>` deep link and verify it opens Vehicle Agent directly.
3. Configure Digital Asset Links only after the official release signing certificate is available; verify both HTTPS domains on a physical Android device.
4. Test a valid, revoked, expired, and malformed invitation, including single-use and reusable invitation policies.
5. Verify enrollment cannot start until the employee taps the explicit location-sharing consent action.
6. Test Android 10, Android 11+, and Android 13+ permission flows.
7. Verify the database stores the actual reported capabilities rather than hardcoded true values.
8. Confirm GPS notification, stop action, reboot behavior, and two separate devices using one reusable invitation.
9. Queue location-sync and diagnostics commands; verify delivery retry, acknowledgement, completion/failure, and audit events.
10. Review the database migration state before any deployment. Do not apply migrations to production as part of this branch-only change.

## Release status

Manual Android workflow runs on this feature branch upload a branch-specific Actions artifact only; the shared latest-test GitHub Release is published only from main. This prevents feature-branch validation from replacing the APK currently used by testers.

This branch contains source changes only. It has not been deployed, merged into main, or installed on a physical device. A successful CI build and real-device acceptance tests are required before release.

## Fleet Admin Console v1

The Arabic RTL web console at `/` provides:
- Admin-key protected access to fleet and invitation APIs.
- Reusable multi-device invitation creation and revocation.
- Fleet overview counts, search and connection filters.
- Device model, Android SDK, Root heuristic, last-seen and last GPS position.
- Audited device revocation that preserves the device and event history.
- Link generation from the request's active origin, so the admin console creates `/install/<token>` URLs on the domain used to open the console instead of hardcoding a Vercel hostname.
- Vehicle registry with plate number, label and driver name; assign or unassign a registered device to an active vehicle with an audit event.
- Device command history showing queued, delivered, acknowledged, completed, failed and expired states.

The console exposes only two allowlisted device actions: request a fresh location upload and request device diagnostics. The Android Agent polls commands while its visible tracking service is running, acknowledges delivery, executes these two actions, and reports completion or failure. Remote configuration changes, remote shell, remote support sessions, and arbitrary commands are not enabled.

## Custom domain status

The feature branch targets `fleet.otpprovider.com`. DNS and Vercel domain verification were reported successful in the latest domain check. This does not mean the feature branch is deployed to that hostname. Keep production routing unchanged until the feature branch has passed build, signed-APK, App Link, and physical-device acceptance checks.

A custom domain improves branding and link continuity but cannot guarantee that a link will never be blocked by browsers, carriers, or security filters.

## Preview and release status

- Web build workflow passed for the feature branch before the latest manifest-only change.
- Vercel preview deployment was READY for the earlier feature-branch commit; the latest commit still requires a fresh build/deployment check.
- Production branch and production database were not changed.
- The PR remains open and unmerged.

## Remote command implementation

- The vehicle service polls the authenticated command endpoint while tracking is active, on a 45-second interval.
- Delivery is retried after 90 seconds if a command was delivered but never acknowledged; delivery attempts and timestamps are recorded.
- Supported commands are `request_location_sync` and `request_diagnostics`. The app acknowledges, executes, and reports a terminal result.
- The backend expires stale commands and writes audit events for admin queueing and device status changes.
- `refresh_config`, remote support, remote shell, arbitrary command execution, and hidden control are intentionally not enabled.
- The additive migrations `0002_device_command_delivery.sql` and `0003_reusable_pairing_invites.sql` were applied only to the isolated Neon development branch for QA. Production was not modified.
- The reusable invitation migration was validated with a new preview-only invitation; the deployed preview API returned `valid: true`, `expires_at: null`, `multi_device: true`, and `unlimited: true`.

## Isolated feature-branch test environment

- The feature branch's Vercel Preview environment has a branch-scoped `TRACKCAR_DATABASE_URL` pointing to Neon branch `track-car-dev-bootstrap`; Production variables and production database were not changed.
- The selected Neon branch was checked before use: `devices`, `locations`, and `pairing_invites` each had zero rows. It is separate from the default production branch. A single-use QA invitation was created there with a 24-hour expiry for the Infinix X669C test. The installer page now displays the actual server-reported usage limit and expiry rather than claiming every invitation is reusable.
- The Android Agent API base URL in this feature APK points to the stable Vercel feature-branch preview alias, never the production alias.
- The feature APK is published as a commit-specific GitHub prerelease; the installer page points to the matching test APK tag, not the production/latest release.
- The test database branch includes a small pre-existing admin-user table from its historical bootstrap snapshot; do not use it for real fleet data. It is only for controlled QA. Do not promote this branch to production.
