# Track Car — Current Implementation Status

Last verified: 2026-11-28

## Current product structure

- Repository: https://github.com/ibrahemahmedabdo1-ai/track-car
- Unified Android application module: `apps/trackcar-android`
- Android workspaces: Admin, Vehicle Agent, and device diagnostics.
- Web platform and API: `web/`
- Production Vercel project: `track-car-platform` (root directory `web`)
- Neon production database: project `silent-shape-33906165`, branch `production` (`br-lively-sea-b5o9hotj`), database `trackcar`.

## Approved installation-link behavior

This is the current policy and supersedes all earlier 24-hour or one-time-link wording:

- Admin creates one reusable installation link.
- The link has no automatic expiry: `expires_at = NULL`.
- The link has no maximum enrollment count: `max_uses = NULL`.
- The same link can enroll multiple Android devices.
- Each enrollment creates a separate device row, unique device code, unique device API token, consent row, and enrollment event.
- The device name supplied by each enrolling device is saved independently; devices are not merged.
- Every device user must separately confirm the in-app location notice and grant Android permissions.
- Admin may revoke the link at any time. Revocation blocks future enrollments through that link but does not remove or revoke already-enrolled devices.
- Raw invitation tokens are generated randomly and only their SHA-256 hashes are stored in Neon.

### Database and live API verification

- Production migration applied on 2026-11-28: `pairing_invites.expires_at` and `pairing_invites.max_uses` are nullable.
- Live validation test on 2026-11-28 inserted a temporary unlimited invitation, called the deployed `GET /api/install/[token]`, and received `valid: true`, `expires_at: null`, `multi_device: true`, and `unlimited: true`.
- The temporary test invitation was deleted immediately after the check.
- This verifies the deployed link-validation policy. A database-level test also claimed the same unlimited invite twice without increasing its finite-use counter; the temporary row was deleted. A complete two-physical-device enrollment test is still outstanding.

## Web platform and deployment

- Production URL: https://track-car-platform-git-main-otpprovider.vercel.app
- Latest security-header deployment: `dpl_DeByAa8GuG6RNDBekyHd5JuZEeCx`
- Deployment state: READY
- Commit: `e47ce7a71f75269884cb6500ed6ab86838ed01a9`
- GitHub Web Build run `46100686520`: success.
- Live `GET /api/health`: HTTP 200, `ok: true`, `database: connected`.
- Verified live headers include `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, HSTS, and `Permissions-Policy`.
- Installation pages return no-store and noindex headers; install-token validation responses return no-store.
- The production runtime uses the server-side Neon role `trackcar_runtime` via `TRACKCAR_DATABASE_URL`; `TRACKCAR_ADMIN_KEY` remains server-side.

## Android application and latest test APK

- One unified Android APK includes Admin, Vehicle Agent, and device diagnostics workspaces.
- Foreground GPS service displays a persistent Android notification and provides a Stop action.
- Enrollment requires an explicit in-app location consent checkbox and Android location permission.
- Each enrolled device receives its own device token; only its SHA-256 hash is stored in Postgres.
- Device heartbeat and GPS samples are sent to authenticated API routes.
- The Agent maintains a bounded local queue for location samples when network requests fail.
- Reboot restart is opt-in and permission-gated; Android and head-unit OEM restrictions vary.
- Admin Android UI states that install links have no automatic expiry and can enroll multiple separate devices.
- Admin web and Android interfaces now include installation-link history, enrolled-device counts, active/revoked state, and revocation by invitation ID. The full raw link is returned only at creation; only its hash is stored, so a lost URL must be replaced rather than recovered.
- Latest unified debug APK build: GitHub Actions run `46101117811`, conclusion SUCCESS, commit `06626f409a947ca5f5b3dafb6c0b467916e032f7`. It includes the Admin invitation-history/revocation screen.
- Latest APK asset size: 9,545,895 bytes.
- The automated test release asset was refreshed on 2026-11-28:
  https://github.com/ibrahemahmedabdo1-ai/track-car/releases/download/track-car-android-latest/TrackCar.apk
- This is a DEBUG-signed internal test APK, not the production-signed release.

## Production signing — prepared, not yet activated

- This is the first official release; no previous production signing key was reported.
- `apps/trackcar-android/build.gradle.kts` has release signing configuration.
- Manual workflow: `.github/workflows/android-release.yml`.
- The workflow checks the required secrets, verifies the keystore alias, builds the release APK, runs `apksigner verify`, and uploads the APK and SHA-256 checksum.
- Windows helper script: `scripts/windows/create-trackcar-release-keystore.ps1`.
- The helper creates a new 4096-bit RSA JKS signing key and a local Base64 file. The `signing/` folder and signing-key files are ignored by Git.
- The following GitHub Actions repository secrets still must be added by the repository owner:
  1. `TRACKCAR_RELEASE_KEYSTORE_BASE64`
  2. `TRACKCAR_RELEASE_KEYSTORE_PASSWORD`
  3. `TRACKCAR_RELEASE_KEY_ALIAS` (helper default: `trackcar-release`)
  4. `TRACKCAR_RELEASE_KEY_PASSWORD` (same as store password when using the helper)
- Never commit the keystore or send passwords in chat. Back up the keystore and passwords securely in at least two places. Losing the signing key can prevent future app updates.
- The signed-release workflow has not yet run because the signing secrets are not configured.

## Remaining acceptance tests before calling the project complete

1. Generate and safely back up the first official release keystore; add the four GitHub Actions secrets.
2. Run the signed production APK workflow and verify the signature and checksum.
3. Install the APK on at least two physical Android devices using the same reusable invitation link.
4. Verify both devices appear as separate records, each with its own device code, consent, heartbeat, and GPS coordinates.
5. Revoke the shared link; verify new enrollments are rejected while already-enrolled devices remain registered.
6. Test foreground GPS, network loss and queue recovery, stop action, and reboot behavior on the actual target head-unit models.
7. Decide and perform custom-domain migration only after acceptance tests; existing legacy Vercel projects/domains have not been migrated.

## Important scope and safety notes

- No silent installation or hidden location tracking is implemented.
- Android installation requires the device user to confirm the package installer.
- Location sharing requires an in-app user action and Android permissions.
- A successful CI build or API health check does not replace physical-device testing.


## Deployment and build gates — 2026-11-28 follow-up

- The latest web source (including admin install-link history, ID-based revocation, and no-store API responses) passes GitHub Web Build run `46101014094` on commit `74923832f4760774c43ba4e005ac5b98cb6a2f63`.
- Vercel's current production deployment is still on commit `59438a57a7140f6cc38a0d07eaa67dc693ae19bc`. The latest web UI/security-helper commit has not yet been deployed.
- A manual production deployment attempt was blocked by Vercel's `api-deployments-free-per-day` limit (more than 100 deployments in the current daily window; retry after 24 hours). Do not claim the newest web Admin page is live until a later deployment reaches READY.
- Android Admin link-history UI compiled successfully after the Kotlin source formatting issue was corrected. GitHub Actions run `46101117811` on commit `06626f409a947ca5f5b3dafb6c0b467916e032f7`: SUCCESS. Artifact `15245363757` (`track-car-unified-apk`) was uploaded; the `track-car-android-latest` test release asset was refreshed at 2026-11-28 03:06 UTC. APK size: 9,545,895 bytes.

## Feature branch progress — 2026-12-13

The following work is on `feat/autonomous-enrollment-v1` only. It is not merged or deployed to Production.

### Enrollment and Android Agent
- The unified Android package is versioned as 0.3.0 / versionCode 3 for the next feature test build.
- The invitation page now renders the actual server-reported single-use/reusable and expiry policy; it no longer tells a one-use invitation that it can enroll multiple devices.
- The Agent prevents duplicate enrollment in the same app installation once a device token is saved. Android 13+ enrollment requires notification permission for the visible foreground-service status.
- The user gives one explicit in-app location-sharing approval before Android permission prompts. Tracking remains visible and stoppable.
- Background restart settings can restart the foreground service after the user returns from Android settings.
- Heartbeat runs periodically even when no fresh GPS fix is available.
- GPS queue upload is serialized to avoid concurrent sends and duplicate re-queuing of the current point. The queue is flushed periodically even if the vehicle is stationary, and the original GPS fix timestamp is retained.

### Device commands
- The Agent polls authenticated commands while its visible tracking service is active.
- The server retries unacknowledged delivered commands after 90 seconds and records delivery attempts.
- Implemented commands: `request_location_sync` and `request_diagnostics`.
- The Admin Console can queue both commands and displays the last 100 command results, states and delivery attempts.
- The Admin Console now registers fleet vehicles (plate, label, driver) and assigns/unassigns active vehicles to enrolled devices with audit events.
- Unsupported `refresh_config`, remote support, shell, arbitrary commands and hidden control are not exposed by the Admin API.
- Additive migrations `0002_device_command_delivery.sql` and `0003_reusable_pairing_invites.sql` were applied to the isolated Neon development branch only. The preview API confirmed an unlimited invitation with null expiry and null max-use. Production schema was not changed.

### Current validation limits
- GitHub Actions Android build run 49171992620 completed successfully for unified APK 0.3.3 (versionCode 6). APK asset size: 9,557,506 bytes. SHA-256: `870615db39498dc2d00ba5c45995ab3776bf20d12f9a3dbd6bf059a43e902f9a`. Feature prerelease: https://github.com/ibrahemahmedabdo1-ai/track-car/releases/tag/track-car-android-test-6dacb60e1d2dd38ddce8d4d7803aaed7d9621cfd. The installer page points to this APK.
- Latest web changes require a successful Vercel Preview build and live endpoint checks.
- Physical-device install, GPS accuracy, command execution, reboot recovery and multi-device invitation behavior remain unverified until acceptance testing.
- The feature APK is debug-signed. A production-signed release still requires the owner to create and securely back up a signing keystore and configure GitHub Actions secrets. Never share signing secrets in chat.
- The QA invitation is a single-use, 24-hour invitation for controlled testing. A separately created Admin invitation is unlimited/reusable until revoked.
- Do not merge, migrate, or deploy to Production until the acceptance checks pass and the owner approves.

## Completion follow-up — 2026-12-14

- Added a dedicated Arabic RTL device detail route at `/devices/[id]`, linked from every device row in Fleet Admin.
- The device detail API returns only the selected device's metadata, capabilities, last 100 locations, last 100 events, last 100 commands, and consent history. Every query is scoped by that device UUID.
- Added migration `0004_idempotent_device_enrollment.sql` to add a nullable per-installation identity and a unique partial index. Existing enrolled devices are preserved.
- Updated the Android Agent to persist a random installation UUID and a cryptographically random device token before sending the enrollment request. Retries from the same app installation return the existing device record only when the saved token matches; a different token or revoked device is rejected.
- Applied the additive `installation_id` column and unique partial index to Neon Preview branch `track-car-dev-bootstrap` only.
- Unified APK version: 0.3.4 / versionCode 7. GitHub Actions run `49255735887`: SUCCESS. Release APK asset: 9,558,007 bytes; SHA-256: `038ee19ad58b1352b2664e8f3e0f8148f75c95331d4cae313a8cc7a5ef368ea6`.
- Feature preview deployment for branch `feat/autonomous-enrollment-v1` is READY at https://track-car-platform-git-feat-autonomous-enrol-4cbe80-otpprovider.vercel.app.
- A permanent preview QA invitation was created with `expires_at=NULL` and `max_uses=NULL`. It remains revocable. Physical-device multi-enrollment, GPS delivery, and duplicate retry acceptance tests are still pending.
- The APK is DEBUG-signed. This is an internal preview test build, not a production-signed release.
- Production database, Production deployment, and `main` remain unchanged. PR remains open and draft.
