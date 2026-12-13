package com.trackcar.agent

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextField
import androidx.compose.runtime.*
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp

class MainActivity : ComponentActivity() {
    private var pendingPairingCode: String = ""
    private var statusCallback: ((String) -> Unit)? = null
    private var enrollmentCompleteCallback: ((String) -> Unit)? = null

    private val locationPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { grants ->
        val locationGranted = grants[Manifest.permission.ACCESS_FINE_LOCATION] == true ||
            grants[Manifest.permission.ACCESS_COARSE_LOCATION] == true ||
            Build.VERSION.SDK_INT < 23
        val notificationsGranted = Build.VERSION.SDK_INT < 33 ||
            grants[Manifest.permission.POST_NOTIFICATIONS] == true ||
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        when {
            !locationGranted -> statusCallback?.invoke("Location permission is required to enroll this vehicle.")
            !notificationsGranted -> statusCallback?.invoke("Allow Track Car notifications so the active vehicle tracking service remains visible, then try again.")
            else -> continueEnrollmentAfterForegroundPermission()
        }
    }

    private val backgroundPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        val prefs = getSharedPreferences("trackcar_agent", MODE_PRIVATE)
        prefs.edit().putBoolean("auto_start", granted).apply()
        if (prefs.getBoolean("pending_enrollment_after_background", false)) {
            prefs.edit().putBoolean("pending_enrollment_after_background", false).apply()
            if (granted) enrollPendingDevice()
            else statusCallback?.invoke("Background location was not enabled. Enrollment is paused; you can retry after enabling it in Android settings.")
        } else {
            statusCallback?.invoke(if (granted) "Background location permission enabled." else "Background location permission was not granted.")
            if (granted && prefs.getBoolean("auto_start", false)) startTrackingService()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val inviteToken = intent?.getStringExtra("install_invite_token")
            ?: intent?.data?.lastPathSegment.orEmpty()
        val isInviteLink = inviteToken.matches(Regex("[a-fA-F0-9]{64}"))
        setContent {
            AgentScreen(
                initialPairingCode = inviteToken,
                initialDeviceCode = getSharedPreferences("trackcar_agent", MODE_PRIVATE).getString("device_code", "").orEmpty(),
                isInviteLink = isInviteLink,
                onEnroll = { code, update, complete ->
                    statusCallback = update
                    enrollmentCompleteCallback = complete
                    pendingPairingCode = code.trim()
                    if (pendingPairingCode.length < 20) update("Enter a valid pairing code from the fleet administrator.")
                    else requestTrackingPermissions()
                },
                onEnableAutoStart = { update -> statusCallback = update; requestBackgroundPermission() },
                onStop = { update ->
                    statusCallback = update
                    getSharedPreferences("trackcar_agent", MODE_PRIVATE).edit().putBoolean("auto_start", false).apply()
                    stopService(Intent(this, TrackingService::class.java))
                    update("Location service stopped.")
                }
            )
        }
    }

    override fun onResume() {
        super.onResume()
        val prefs = getSharedPreferences("trackcar_agent", MODE_PRIVATE)
        if (prefs.getBoolean("pending_auto_start", false) && Build.VERSION.SDK_INT >= 30) {
            val granted = checkSelfPermission(Manifest.permission.ACCESS_BACKGROUND_LOCATION) == PackageManager.PERMISSION_GRANTED
            prefs.edit().putBoolean("pending_auto_start", false).putBoolean("auto_start", granted).apply()
            if (granted) startTrackingService()
        }
        if (prefs.getBoolean("pending_enrollment_after_background", false) && Build.VERSION.SDK_INT >= 30) {
            val granted = checkSelfPermission(Manifest.permission.ACCESS_BACKGROUND_LOCATION) == PackageManager.PERMISSION_GRANTED
            prefs.edit().putBoolean("pending_enrollment_after_background", false).apply()
            if (granted) enrollPendingDevice()
            else statusCallback?.invoke("Enable Allow all the time for Track Car in Android app permissions to finish vehicle enrollment.")
        }
    }

    private fun requestTrackingPermissions() {
        val permissions = mutableListOf(
            Manifest.permission.ACCESS_FINE_LOCATION,
            Manifest.permission.ACCESS_COARSE_LOCATION
        )
        if (Build.VERSION.SDK_INT >= 33) permissions += Manifest.permission.POST_NOTIFICATIONS
        if (Build.VERSION.SDK_INT >= 23) locationPermissionLauncher.launch(permissions.toTypedArray())
        else continueEnrollmentAfterForegroundPermission()
    }

    private fun continueEnrollmentAfterForegroundPermission() {
        if (Build.VERSION.SDK_INT >= 29 &&
            checkSelfPermission(Manifest.permission.ACCESS_BACKGROUND_LOCATION) != PackageManager.PERMISSION_GRANTED
        ) {
            getSharedPreferences("trackcar_agent", MODE_PRIVATE).edit()
                .putBoolean("pending_enrollment_after_background", true)
                .apply()
            if (Build.VERSION.SDK_INT >= 30) {
                statusCallback?.invoke("Allow all-the-time location in Android settings to enable vehicle tracking while the app is in the background.")
                startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + packageName)))
            } else {
                backgroundPermissionLauncher.launch(Manifest.permission.ACCESS_BACKGROUND_LOCATION)
            }
            return
        }
        enrollPendingDevice()
    }

    private fun enrollPendingDevice() {
        statusCallback?.invoke("Connecting securely to Track Car…")
        DeviceApi.enroll(this, pendingPairingCode) { success, message ->
            runOnUiThread {
                statusCallback?.invoke(message)
                if (success) {
                    getSharedPreferences("trackcar_agent", MODE_PRIVATE).edit().putBoolean("auto_start", true).apply()
                    enrollmentCompleteCallback?.invoke(getSharedPreferences("trackcar_agent", MODE_PRIVATE).getString("device_code", "Vehicle enrolled").orEmpty())
                    startTrackingService()
                }
            }
        }
    }

    private fun startTrackingService() {
        val serviceIntent = Intent(this, TrackingService::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) startForegroundService(serviceIntent) else startService(serviceIntent)
    }

    private fun requestBackgroundPermission() {
        if (Build.VERSION.SDK_INT >= 30 &&
            checkSelfPermission(Manifest.permission.ACCESS_BACKGROUND_LOCATION) != PackageManager.PERMISSION_GRANTED
        ) {
            getSharedPreferences("trackcar_agent", MODE_PRIVATE).edit().putBoolean("pending_auto_start", true).apply()
            startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + packageName)))
        } else if (Build.VERSION.SDK_INT == 29 &&
            checkSelfPermission(Manifest.permission.ACCESS_BACKGROUND_LOCATION) != PackageManager.PERMISSION_GRANTED
        ) {
            backgroundPermissionLauncher.launch(Manifest.permission.ACCESS_BACKGROUND_LOCATION)
        } else {
            getSharedPreferences("trackcar_agent", MODE_PRIVATE).edit().putBoolean("auto_start", true).apply()
            startTrackingService()
            statusCallback?.invoke("Automatic restart permission enabled.")
        }
    }
}

@Composable
private fun AgentScreen(
    initialPairingCode: String = "",
    initialDeviceCode: String = "",
    isInviteLink: Boolean = false,
    onEnroll: (String, (String) -> Unit, (String) -> Unit) -> Unit,
    onEnableAutoStart: ((String) -> Unit) -> Unit,
    onStop: ((String) -> Unit) -> Unit
) {
    var code by remember { mutableStateOf(initialPairingCode) }
    var status by remember { mutableStateOf("Ready to validate the secure fleet invitation.") }
    var enrolled by remember { mutableStateOf(initialDeviceCode.isNotBlank()) }
    var deviceCode by remember { mutableStateOf(initialDeviceCode) }
    MaterialTheme(colorScheme = androidx.compose.material3.darkColorScheme(primary = Color(0xFF38C7D8), background = Color(0xFF0B1424))) {
        CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
            Surface(modifier = Modifier.fillMaxSize(), color = Color(0xFF0B1424)) {
                Column(modifier = Modifier.fillMaxSize().padding(24.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                    Text("TRACK CAR", color = Color(0xFF38C7D8),
                        style = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Ltr))
                    Text("Vehicle Agent", color = Color.White,
                        style = MaterialTheme.typography.headlineMedium.copy(textDirection = TextDirection.Ltr))
                    Text("Secure vehicle enrollment and GPS sync", color = Color(0xFFB7C7DA),
                        style = MaterialTheme.typography.bodyLarge.copy(textDirection = TextDirection.Ltr))
                    if (enrolled) {
                        Text("Device enrolled: $deviceCode", color = Color(0xFF9BE4D1), style = MaterialTheme.typography.titleMedium.copy(textDirection = TextDirection.Ltr))
                    } else TextField(
                        value = code,
                        onValueChange = { if (!isInviteLink) code = it },
                        readOnly = isInviteLink,
                        label = {
                            Text(
                                if (isInviteLink) "Secure installation invitation" else "Fleet pairing code",
                                style = MaterialTheme.typography.bodySmall.copy(textDirection = TextDirection.Ltr)
                            )
                        },
                        singleLine = true
                    )
                    if (!enrolled) Text(
                        "By tapping the button below, you authorize this company vehicle device to share its location with the fleet administrator. Tracking remains visible in Android and can be stopped in this app.",
                        color = Color(0xFFB7C7DA),
                        style = MaterialTheme.typography.bodyMedium.copy(textDirection = TextDirection.Ltr)
                    )
                    if (!enrolled) Button(onClick = { onEnroll(code, { status = it }, { registeredCode -> enrolled = true; deviceCode = registeredCode }) }) {
                        Text("I authorize location sharing — continue",
                            style = MaterialTheme.typography.labelLarge.copy(textDirection = TextDirection.Ltr))
                    }
                    Button(onClick = { onEnableAutoStart { status = it } }) {
                        Text("Start / review automatic tracking",
                            style = MaterialTheme.typography.labelLarge.copy(textDirection = TextDirection.Ltr))
                    }
                    Button(onClick = { onStop { status = it } }) {
                        Text("Stop location service",
                            style = MaterialTheme.typography.labelLarge.copy(textDirection = TextDirection.Ltr))
                    }
                    Text(
                        status,
                        color = if (status.contains("failed") || status.contains("required") || status.contains("Enable")) Color(0xFFFF9A9A) else Color(0xFF9BE4D1),
                        style = MaterialTheme.typography.bodyMedium.copy(textDirection = TextDirection.Ltr)
                    )
                    Text(
                        "Android will ask for foreground and background location permissions. GPS collection runs as a visible foreground service with an ongoing notification.",
                        color = Color(0xFF8299B2),
                        style = MaterialTheme.typography.bodySmall.copy(textDirection = TextDirection.Ltr)
                    )
                }
            }
        }
    }
}
