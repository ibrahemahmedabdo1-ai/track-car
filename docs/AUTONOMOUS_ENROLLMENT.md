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
6. The invitation is prefilled and read-only. The employee reviews and checks the explicit location-sharing consent.
7. The Agent requests foreground location/notification permission. On Android 10 it requests background location; on Android 11+ it opens the app settings page so the employee can select **Allow all the time**.
8. Only after the required permission is granted does the Agent submit enrollment. The backend validates the invitation, creates a unique device record and token, records the consent event, and returns the device credential.
9. The Agent starts its visible location foreground service. The dashboard can then receive heartbeat and GPS updates.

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

- An ordinary website or application cannot silently install its own APK.
- The app cannot grant itself runtime, background-location, notification, accessibility, Device Owner, or Root privileges.
- Android 11+ requires the user to grant background location through system settings.
- Foreground GPS collection must remain visible through Android's foreground-service notification.
- Battery restrictions and reboot behavior vary by manufacturer and vehicle head unit.
- The link can automate app routing and data entry, but it cannot replace the package-installer confirmation or protected permission approvals.

## Acceptance checks before deployment

1. Build the unified APK on this branch.
2. Test a cold-start trackcar://install/<token> deep link and verify it opens Vehicle Agent directly.
3. Test a valid, revoked, expired, and malformed invitation.
4. Verify enrollment is rejected without the explicit consent checkbox.
5. Test Android 10, Android 11+, and Android 13+ permission flows.
6. Verify the database stores the actual reported capabilities rather than hardcoded true values.
7. Confirm GPS notification, stop action, reboot behavior, and two separate devices using one invitation.
8. Review the database migration state before any deployment. Do not apply migrations to production as part of this branch-only change.

## Release status

Manual Android workflow runs on this feature branch upload a branch-specific Actions artifact only; the shared latest-test GitHub Release is published only from main. This prevents feature-branch validation from replacing the APK currently used by testers.

This branch contains source changes only. It has not been deployed, merged into main, or installed on a physical device. A successful CI build and real-device acceptance tests are required before release.
