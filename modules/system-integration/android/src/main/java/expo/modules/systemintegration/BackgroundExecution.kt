package expo.modules.systemintegration

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import java.util.Locale
import androidx.core.app.NotificationCompat
import androidx.core.app.RemoteInput

/** Shares numeric notification identities with the foreground execution service. */
internal object BackgroundExecution {
  private const val OWNER = "cherry-background-activity"
  private const val RUNNING_CHANNEL = "RN_BACKGROUND_ACTIONS_CHANNEL"
  private const val ATTENTION_CHANNEL = "generation-updates"
  /**
   * DESIGN.md notification brand red. Android draws the small-icon mask black on light
   * accents (luminance > 0.179), so `brand` #FF5757 is darkened to keep the mark white.
   */
  private const val BRAND_COLOR = 0xFFC74444.toInt()
  private const val WIFI_LOCK_TAG = "CherryStudio:background-execution"
  private var wifiLock: WifiManager.WifiLock? = null

  private val VENDOR_GROUPS = mapOf(
    "xiaomi" to "xiaomi",
    "redmi" to "xiaomi",
    "poco" to "xiaomi",
    "huawei" to "huawei",
    "honor" to "huawei",
    "oppo" to "oppo",
    "oneplus" to "oppo",
    "realme" to "oppo",
    "vivo" to "vivo",
    "iqoo" to "vivo",
    "samsung" to "samsung",
    "meizu" to "meizu"
  )

  private val VENDOR_COMPONENTS: Map<String, List<Pair<String, String>>> = mapOf(
    "xiaomi" to listOf(
      "com.miui.securitycenter" to "com.miui.permcenter.autostart.AutoStartManagementActivity",
      "com.miui.powerkeeper" to "com.miui.powerkeeper.ui.HiddenAppsConfigActivity"
    ),
    "huawei" to listOf(
      "com.huawei.systemmanager" to "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity",
      "com.huawei.systemmanager" to "com.huawei.systemmanager.optimize.process.ProtectActivity",
      "com.huawei.systemmanager" to "com.huawei.systemmanager.appcontrol.activity.StartupAppControlActivity"
    ),
    "oppo" to listOf(
      "com.coloros.safecenter" to "com.coloros.safecenter.permission.startup.StartupAppListActivity",
      "com.coloros.safecenter" to "com.coloros.safecenter.startupapp.StartupAppListActivity",
      "com.oppo.safe" to "com.oppo.safe.permission.startup.StartupAppListActivity",
      "com.oplus.battery" to "com.oplus.powermanager.fuelgaue.PowerUsageModelActivity"
    ),
    "vivo" to listOf(
      "com.iqoo.secure" to "com.iqoo.secure.ui.phoneoptimize.AddWhiteListActivity",
      "com.vivo.permissionmanager" to "com.vivo.permissionmanager.activity.BgStartUpManagerActivity",
      "com.iqoo.secure" to "com.iqoo.secure.ui.phoneoptimize.BgStartUpManager"
    ),
    "samsung" to listOf(
      "com.samsung.android.lool" to "com.samsung.android.sm.battery.ui.BatteryActivity",
      "com.samsung.android.sm" to "com.samsung.android.sm.battery.ui.BatteryActivity"
    ),
    "meizu" to listOf(
      "com.meizu.safe" to "com.meizu.safe.permission.SmartBGActivity",
      "com.meizu.safe" to "com.meizu.safe.security.SHOW_APPSEC"
    )
  )

  @Synchronized
  fun notificationId(context: Context, key: String): Int {
    val store = context.getSharedPreferences("background-task-notifications", Context.MODE_PRIVATE)
    if (store.contains(key)) return store.getInt(key, 0)
    val id = store.getInt("next-id", 100000)
    check(id < Int.MAX_VALUE) { "Notification identities exhausted" }
    check(store.edit().putInt(key, id).putInt("next-id", id + 1).commit())
    return id
  }

  fun settings(context: Context): Map<String, Any?> {
    val power = context.getSystemService(PowerManager::class.java)
    return mapOf(
      "batteryOptimizationExempt" to power.isIgnoringBatteryOptimizations(context.packageName),
      "lowPowerMode" to power.isPowerSaveMode,
      "liveActivitiesEnabled" to null,
      "manufacturer" to Build.MANUFACTURER
    )
  }

  fun openSettings(context: Context) {
    val intent = Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    try { context.startActivity(intent) }
    catch (_: Exception) {
      openAppDetails(context)
    }
  }

  fun requestBatteryOptimizationExemption(context: Context) {
    val power = context.getSystemService(PowerManager::class.java)
    if (power?.isIgnoringBatteryOptimizations(context.packageName) == true) return
    val intent = Intent(
      Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
      Uri.parse("package:${context.packageName}")
    ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    try { context.startActivity(intent) }
    catch (_: Exception) {
      openSettings(context)
    }
  }

  fun openVendorSettings(context: Context) {
    val vendor = listOf(Build.BRAND, Build.MANUFACTURER)
      .map { it.orEmpty().trim().lowercase(Locale.ROOT) }
      .firstNotNullOfOrNull { VENDOR_GROUPS[it] }
    val candidates = VENDOR_COMPONENTS[vendor].orEmpty()
    for ((pkg, cls) in candidates) {
      val intent = Intent().setComponent(ComponentName(pkg, cls))
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      if (context.packageManager.resolveActivity(intent, PackageManager.MATCH_DEFAULT_ONLY) != null) {
        try {
          context.startActivity(intent)
          return
        } catch (_: Exception) {
          // Try next vendor activity before falling back to app details.
        }
      }
    }
    openAppDetails(context)
  }

  @Synchronized
  fun acquireWifiLock(context: Context) {
    val existing = wifiLock
    if (existing != null && existing.isHeld) return
    val wifi = context.applicationContext.getSystemService(WifiManager::class.java) ?: return
    val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      WifiManager.WIFI_MODE_FULL_LOW_LATENCY
    } else {
      @Suppress("DEPRECATION")
      WifiManager.WIFI_MODE_FULL_HIGH_PERF
    }
    val lock = existing ?: wifi.createWifiLock(mode, WIFI_LOCK_TAG).apply {
      setReferenceCounted(false)
      wifiLock = this
    }
    try { lock.acquire() } catch (_: Exception) {}
  }

  @Synchronized
  fun releaseWifiLock() {
    val lock = wifiLock ?: return
    try {
      if (lock.isHeld) lock.release()
    } catch (_: Exception) {}
  }

  private fun openAppDetails(context: Context) {
    context.startActivity(
      Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}"))
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    )
  }

  fun show(context: Context, id: Int, title: String, body: String, url: String?, ongoing: Boolean, alert: Boolean, channelName: String, options: Map<String, Any?>?) {
    @Suppress("UNCHECKED_CAST")
    val actions = options?.get("actions") as? Map<String, Any?>
    val manager = context.getSystemService(NotificationManager::class.java)
    val channelId = if (alert) ATTENTION_CHANNEL else RUNNING_CHANNEL
    manager.createNotificationChannel(NotificationChannel(channelId, channelName,
      if (alert) NotificationManager.IMPORTANCE_HIGH else NotificationManager.IMPORTANCE_LOW))
    val intent = if (url != null) Intent(Intent.ACTION_VIEW, Uri.parse(url)).setPackage(context.packageName)
      else context.packageManager.getLaunchIntentForPackage(context.packageName)
        ?: Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER).setPackage(context.packageName)
    intent.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    val contentIntent = PendingIntent.getActivity(context, id, intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    val extras = Bundle().apply {
      putString("owner", OWNER)
      putBoolean("terminal", !ongoing)
      if (ongoing && actions != null) putString("actionToken", actions["token"] as? String)
      if (Build.VERSION.SDK_INT >= 36) {
        // Android 16 QPR1's promotion request also works on compatible OEM surfaces.
        // API 36's initial SDK lacks the builder APIs; use the documented extras.
        val promoted = ongoing && actions?.get("promoted") != false
        putBoolean("android.requestPromotedOngoing", promoted)
        if (promoted) putString("android.shortCriticalText", body.substringBefore('\n'))
      }
    }
    val icon = context.resources.getIdentifier("notification_icon", "drawable", context.packageName)
    val content = if (ongoing && actions != null && actions["promoted"] != false) listOf(body.substringBefore('\n'), actions["prompt"] as? String).filterNotNull().joinToString("\n") else body
    val builder = NotificationCompat.Builder(context, channelId)
      .setSmallIcon(icon).setColor(BRAND_COLOR).setContentTitle(title)
      .setContentIntent(contentIntent).setOngoing(ongoing).setAutoCancel(!ongoing)
      .setSilent(!alert).setOnlyAlertOnce(!alert)
      .setVisibility(NotificationCompat.VISIBILITY_PRIVATE).addExtras(extras)
    // Notices stay a flat list; the header line marks each notice's device or connection state.
    (options?.get("subText") as? String)?.let { builder.setSubText(it) }
    if (content.isNotEmpty()) builder.setContentText(content).setStyle(NotificationCompat.BigTextStyle().bigText(content))
    // A connection is a standing state, so its post time carries no information.
    if (options?.get("connection") == true) builder.setShowWhen(false)
    var replyAction: NotificationCompat.Action? = null
    if (ongoing && actions != null) {
      val token = actions["token"] as? String ?: ""
      @Suppress("UNCHECKED_CAST")
      val buttons = actions["buttons"] as? List<Map<String, String>> ?: emptyList()
      for (button in buttons.take(2)) {
        builder.addAction(NotificationCompat.Action.Builder(0, button["label"], actionIntent(context, id, token, button["id"] ?: "", false))
          .setAuthenticationRequired(true).build())
      }
      @Suppress("UNCHECKED_CAST")
      val reply = actions["reply"] as? Map<String, Any?>
      if (reply != null) {
        val input = RemoteInput.Builder("reply").setLabel(reply["placeholder"] as? String)
          .setChoices((reply["choices"] as? List<*>)?.filterIsInstance<String>()?.toTypedArray()).build()
        replyAction = NotificationCompat.Action.Builder(0, reply["label"] as? String, actionIntent(context, id, token, "reply", true))
          .addRemoteInput(input).setAllowGeneratedReplies(false).setAuthenticationRequired(true).build()
        if (Build.VERSION.SDK_INT < 36) builder.addAction(replyAction)
      }
    }
    manager.notify(id, builder.build())
    // Android 16 CDD 3.8.3.1/H-0-5 hides RemoteInput on promoted Live Updates.
    // Keep the status chip and offer text entry in a separate ordinary notice.
    if (Build.VERSION.SDK_INT >= 36 && replyAction != null) {
      val replyExtras = Bundle(extras).apply {
        putBoolean("android.requestPromotedOngoing", false)
        remove("android.shortCriticalText")
      }
      manager.notify(notificationId(context, replyKey(id)), builder.clearActions()
        .addAction(replyAction).setOngoing(false).setAutoCancel(false)
        .setSilent(true).setOnlyAlertOnce(true).addExtras(replyExtras).build())
    } else dismissReply(context, id)
  }

  private fun replyKey(id: Int) = "$OWNER:reply:$id"

  private fun dismissReply(context: Context, id: Int) {
    val store = context.getSharedPreferences("background-task-notifications", Context.MODE_PRIVATE)
    val key = replyKey(id)
    if (store.contains(key)) cancelNotification(context, store.getInt(key, 0))
  }

  private fun cancelNotification(context: Context, id: Int) {
    val manager = context.getSystemService(NotificationManager::class.java)
    val current = manager.activeNotifications.firstOrNull { it.id == id }?.notification
    if (current?.actions?.any { !it.remoteInputs.isNullOrEmpty() } == true) {
      // A direct reply can extend notification lifetime past cancel(). Updating
      // the same identity acknowledges it and removes obsolete reply controls.
      val retired = Notification.Builder.recoverBuilder(context, current)
        .setActions().setRemoteInputHistory(null).setOnlyAlertOnce(true)
        .setExtras(Bundle(current.extras).apply {
          remove("actionToken")
          putBoolean("terminal", true)
        }).build()
      manager.notify(id, retired)
    }
    manager.cancel(id)
  }

  private fun actionIntent(context: Context, id: Int, token: String, actionId: String, mutable: Boolean): PendingIntent {
    val intent = Intent(context, BackgroundTaskActionReceiver::class.java)
      .setData(Uri.Builder().scheme("cherry-background-action").authority(context.packageName).appendPath(token).appendPath(actionId).build())
      .putExtra("notificationId", id).putExtra("token", token).putExtra("actionId", actionId)
    return PendingIntent.getBroadcast(context, id, intent, PendingIntent.FLAG_UPDATE_CURRENT or
      if (mutable) PendingIntent.FLAG_MUTABLE else PendingIntent.FLAG_IMMUTABLE)
  }

  fun dismiss(context: Context, id: Int) {
    dismissReply(context, id)
    cancelNotification(context, id)
  }

  fun dismissCompleted(context: Context, key: String) {
    val store = context.getSharedPreferences("background-task-notifications", Context.MODE_PRIVATE)
    if (!store.contains(key)) return
    val id = store.getInt(key, 0)
    val manager = context.getSystemService(NotificationManager::class.java)
    if (manager.activeNotifications.any { it.id == id && it.notification.extras.getBoolean("terminal") })
      manager.cancel(id)
  }

  fun clearOrphans(context: Context) {
    val manager = context.getSystemService(NotificationManager::class.java)
    for (entry in manager.activeNotifications) {
      if (entry.notification.extras.getString("owner") == OWNER &&
          !entry.notification.extras.getBoolean("terminal")) cancelNotification(context, entry.id)
    }
  }
}
