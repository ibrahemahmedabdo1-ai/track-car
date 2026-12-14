package com.trackcar.agent

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.location.LocationManager
import android.os.Build
import android.os.PowerManager
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.nio.charset.StandardCharsets
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.UUID
import java.security.SecureRandom

object DeviceApi {
    const val BASE_URL = "https://track-car-platform-git-feat-autonomous-enrol-4cbe80-otpprovider.vercel.app"
    private val locationQueueLock = Any()

    fun collectDeviceInfo(context: Context): JSONObject {
        val fineGranted = hasPermission(context, Manifest.permission.ACCESS_FINE_LOCATION)
        val coarseGranted = hasPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION)
        val backgroundGranted = Build.VERSION.SDK_INT < 29 ||
            hasPermission(context, Manifest.permission.ACCESS_BACKGROUND_LOCATION)
        val notificationsGranted = Build.VERSION.SDK_INT < 33 ||
            hasPermission(context, Manifest.permission.POST_NOTIFICATIONS)
        val powerManager = context.getSystemService(Context.POWER_SERVICE) as PowerManager
        val rootIndicators = listOf(
            "/system/bin/su", "/system/xbin/su", "/sbin/su",
            "/system/app/Superuser.apk", "/data/adb/magisk"
        ).filter { File(it).exists() }
        val locationManager = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
        val providers = try { locationManager.getProviders(true) } catch (_: Exception) { emptyList<String>() }

        val capabilities = JSONObject().apply {
            put("fine_location", fineGranted)
            put("coarse_location", coarseGranted)
            put("background_location", backgroundGranted)
            put("notifications", notificationsGranted)
            put("gps_provider", providers.contains(LocationManager.GPS_PROVIDER))
            put("network_provider", providers.contains(LocationManager.NETWORK_PROVIDER))
            put("battery_optimization_exempt", Build.VERSION.SDK_INT >= 23 && powerManager.isIgnoringBatteryOptimizations(context.packageName))
            put("root_indicators", JSONArray(rootIndicators))
            put("root_check", "read_only_file_indicators_not_conclusive")
        }
        return JSONObject().apply {
            put("manufacturer", Build.MANUFACTURER ?: "Unknown")
            put("model", Build.MODEL ?: "Unknown")
            put("codename", Build.DEVICE ?: "")
            put("android_release", Build.VERSION.RELEASE ?: "")
            put("sdk_int", Build.VERSION.SDK_INT)
            put("build_fingerprint", Build.FINGERPRINT ?: "")
            put("security_patch", if (Build.VERSION.SDK_INT >= 23) Build.VERSION.SECURITY_PATCH else "")
            put("cpu_abis", JSONArray(Build.SUPPORTED_ABIS.toList()))
            put("agent_version", "0.3.4")
            put("capabilities", capabilities)
            put("root_state", if (rootIndicators.isEmpty()) "not_detected" else "possible")
        }
    }

    fun enroll(context: Context, pairingCode: String, callback: (Boolean, String) -> Unit) {
        Thread {
            try {
                val prefs = context.getSharedPreferences("trackcar_agent", Context.MODE_PRIVATE)
                val installationId = prefs.getString("installation_id", null) ?: UUID.randomUUID().toString().also {
                    if (!prefs.edit().putString("installation_id", it).commit()) throw IllegalStateException("Could not save installation identity")
                }
                val persistentToken = prefs.getString("pending_enrollment_token", null) ?: run {
                    val bytes = ByteArray(32)
                    SecureRandom().nextBytes(bytes)
                    val generated = Base64.encodeToString(bytes, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
                    if (!prefs.edit().putString("pending_enrollment_token", generated).commit()) throw IllegalStateException("Could not save device credential")
                    generated
                }
                val info = collectDeviceInfo(context)
                val body = JSONObject().apply {
                    put("pairing_code", pairingCode)
                    put("device_label", Build.MODEL ?: "Android vehicle device")
                    put("device_info", info)
                    put("location_consent", true)
                    put("installation_id", installationId)
                    put("device_token", persistentToken)
                }
                val response = request("/api/device/enroll", "POST", null, body)
                val token = response.optString("device_token")
                val deviceId = response.optString("device_id")
                if (token.isBlank() || deviceId.isBlank()) throw IllegalStateException(response.optString("error", "Enrollment response incomplete"))
                prefs.edit()
                    .putString("device_token", token)
                    .putString("device_id", deviceId)
                    .putString("device_code", response.optString("device_code"))
                    .remove("pending_enrollment_token")
                    .apply()
                callback(true, "Vehicle enrolled. GPS sync is starting with the permissions reported by this device.")
            } catch (e: Exception) {
                callback(false, "Enrollment failed: " + (e.message ?: "Network error"))
            }
        }.start()
    }

    fun sendDiagnostics(context: Context, callback: (Boolean, String) -> Unit) {
        Thread {
            try {
                val info = collectDeviceInfo(context)
                request("/api/device/diagnostics", "POST", deviceToken(context),
                    JSONObject().put("device_info", info))
                callback(true, "Diagnostics saved.")
            } catch (e: Exception) {
                callback(false, e.message ?: "Diagnostics request failed")
            }
        }.start()
    }

    fun pollCommands(context: Context, callback: (List<JSONObject>, String?) -> Unit) {
        Thread {
            try {
                val response = request("/api/device/commands", "GET", deviceToken(context), null)
                val source = response.optJSONArray("commands") ?: JSONArray()
                val commands = ArrayList<JSONObject>()
                for (i in 0 until source.length()) {
                    val item = source.optJSONObject(i) ?: continue
                    commands.add(item)
                }
                callback(commands, null)
            } catch (e: Exception) {
                callback(emptyList(), e.message ?: "Command polling failed")
            }
        }.start()
    }

    fun acknowledgeCommand(
        context: Context,
        commandId: String,
        status: String,
        result: JSONObject,
        callback: (Boolean, String) -> Unit = { _, _ -> }
    ) {
        Thread {
            try {
                request("/api/device/commands", "POST", deviceToken(context),
                    JSONObject().put("command_id", commandId).put("status", status).put("result", result))
                callback(true, "Command $status")
            } catch (e: Exception) {
                callback(false, e.message ?: "Command acknowledgement failed")
            }
        }.start()
    }

    fun requestLocationSync(context: Context, callback: (Boolean, String) -> Unit) {
        Thread {
            try {
                val fine = hasPermission(context, Manifest.permission.ACCESS_FINE_LOCATION)
                val coarse = hasPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION)
                if (!fine && !coarse) throw IllegalStateException("Location permission is not granted")
                val manager = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
                val provider = when {
                    fine && manager.isProviderEnabled(LocationManager.GPS_PROVIDER) -> LocationManager.GPS_PROVIDER
                    manager.isProviderEnabled(LocationManager.NETWORK_PROVIDER) -> LocationManager.NETWORK_PROVIDER
                    else -> null
                } ?: throw IllegalStateException("No enabled location provider")
                @Suppress("MissingPermission")
                val location = manager.getLastKnownLocation(provider)
                    ?: throw IllegalStateException("No recent location fix; waiting for the next GPS update")
                if (System.currentTimeMillis() - location.time > 120_000L) throw IllegalStateException("The last GPS fix is older than two minutes; waiting for a fresh fix")
                val speed = if (location.hasSpeed()) location.speed.toDouble() * 3.6 else null
                sendLocation(context, location.latitude, location.longitude, location.accuracy, speed, location.time, callback)
            } catch (e: Exception) {
                callback(false, e.message ?: "Location sync failed")
            }
        }.start()
    }

    fun heartbeat(context: Context) {
        val token = deviceTokenOrNull(context) ?: return
        Thread {
            try {
                val battery = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
                val level = battery?.getIntExtra("level", -1) ?: -1
                val scale = battery?.getIntExtra("scale", -1) ?: -1
                val percent = if (level >= 0 && scale > 0) level * 100 / scale else -1
                val body = JSONObject().put("battery_percent", percent).put("agent_version", "0.3.4")
                request("/api/device/heartbeat", "POST", token, body)
            } catch (_: Exception) { }
        }.start()
    }

    fun sendLocation(
        context: Context,
        latitude: Double,
        longitude: Double,
        accuracy: Float,
        speedKmh: Double?,
        recordedAtMs: Long = System.currentTimeMillis(),
        callback: (Boolean, String) -> Unit = { _, _ -> }
    ) {
        val prefs = context.getSharedPreferences("trackcar_agent", Context.MODE_PRIVATE)
        if (deviceTokenOrNull(context) == null) {
            callback(false, "Device is not enrolled")
            return
        }
        val point = JSONObject().apply {
            put("latitude", latitude)
            put("longitude", longitude)
            put("accuracy_m", accuracy.toDouble())
            if (speedKmh != null) put("speed_kmh", speedKmh)
            val formatter = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
            formatter.timeZone = TimeZone.getTimeZone("UTC")
            put("recorded_at", formatter.format(Date(recordedAtMs)))
        }
        Thread {
            synchronized(locationQueueLock) {
                val points = readPendingLocations(prefs)
                points.put(point)
                while (points.length() > 100) points.remove(0)
                prefs.edit().putString("pending_locations", points.toString()).apply()
                uploadPendingLocationsLocked(context, prefs, callback)
            }
        }.start()
    }

    fun flushPendingLocations(context: Context, callback: (Boolean, String) -> Unit = { _, _ -> }) {
        val prefs = context.getSharedPreferences("trackcar_agent", Context.MODE_PRIVATE)
        if (deviceTokenOrNull(context) == null) return
        Thread {
            synchronized(locationQueueLock) {
                uploadPendingLocationsLocked(context, prefs, callback)
            }
        }.start()
    }

    private fun readPendingLocations(prefs: android.content.SharedPreferences): JSONArray =
        try {
            val pending = prefs.getString("pending_locations", null)
            if (pending.isNullOrBlank()) JSONArray() else JSONArray(pending)
        } catch (_: Exception) { JSONArray() }

    private fun uploadPendingLocationsLocked(
        context: Context,
        prefs: android.content.SharedPreferences,
        callback: (Boolean, String) -> Unit
    ) {
        val points = readPendingLocations(prefs)
        if (points.length() == 0) {
            callback(true, "No queued location samples.")
            return
        }
        try {
            request("/api/device/locations", "POST", deviceToken(context),
                JSONObject().put("locations", points))
            prefs.edit().remove("pending_locations").apply()
            heartbeat(context)
            callback(true, "Location samples uploaded.")
        } catch (e: Exception) {
            prefs.edit().putString("pending_locations", points.toString()).apply()
            callback(false, e.message ?: "Location queued for retry.")
        }
    }

    private fun deviceToken(context: Context): String =
        deviceTokenOrNull(context) ?: throw IllegalStateException("Device is not enrolled")

    private fun deviceTokenOrNull(context: Context): String? =
        context.getSharedPreferences("trackcar_agent", Context.MODE_PRIVATE).getString("device_token", null)

    private fun hasPermission(context: Context, permission: String): Boolean =
        Build.VERSION.SDK_INT < 23 || context.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED

    private fun request(path: String, method: String, token: String?, body: JSONObject?): JSONObject {
        val connection = URL(BASE_URL + path).openConnection() as HttpURLConnection
        try {
            connection.requestMethod = method
            connection.connectTimeout = 10000
            connection.readTimeout = 15000
            connection.setRequestProperty("Accept", "application/json")
            if (!token.isNullOrBlank()) connection.setRequestProperty("Authorization", "Bearer " + token)
            if (body != null) {
                connection.doOutput = true
                connection.setRequestProperty("Content-Type", "application/json")
                connection.outputStream.use { it.write(body.toString().toByteArray(StandardCharsets.UTF_8)) }
            }
            val code = connection.responseCode
            val stream = if (code in 200..299) connection.inputStream else connection.errorStream
            val text = stream?.bufferedReader()?.use { it.readText() } ?: "{}"
            val json = JSONObject(text)
            if (code !in 200..299) throw IllegalStateException(json.optString("error", "HTTP " + code))
            return json
        } finally {
            connection.disconnect()
        }
    }
}
