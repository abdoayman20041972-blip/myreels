package expo.modules.mystorageaccess

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.StatFs
import android.os.storage.StorageManager
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

/**
 * 8.3.0 — the tiny native half of the external-storage migration.
 *
 * Three facts the JS layer cannot get on its own:
 *  - whether the user granted «All files access» (MANAGE_EXTERNAL_STORAGE),
 *  - the system screen where that grant is given (the permission can never be
 *    requested with a dialog; Android only offers the settings page),
 *  - the shared volume's real root and the FREE SPACE on it (the migration must
 *    measure the destination, not the app sandbox: both can be different
 *    volumes, and Paths.availableDiskSpace answers for the sandbox only).
 *
 * The permission itself is declared by the withManageExternalStorage config
 * plugin. This module only reads state and opens the system screen.
 */
class MyStorageAccessModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("MyStorageAccess")

    /** Build.VERSION_CODES.R+ only: below Android 11 the grant does not exist. */
    Function("hasAllFilesAccess") {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        Environment.isExternalStorageManager()
      } else {
        false
      }
    }

    /**
     * Opens Settings > Special app access > All files access for THIS package.
     * Called only from an explicit tap in the hidden screen: the app never
     * throws the user into system settings on its own.
     */
    Function("openAllFilesAccessSettings") {
      val ctx = appContext.reactContext ?: return@Function false
      val packageUri = Uri.parse("package:${ctx.packageName}")
      try {
        val intent = Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, packageUri)
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        ctx.startActivity(intent)
        true
      } catch (missingPerAppPage: Exception) {
        // Some OEM builds do not carry the per-app page; the global list is the
        // documented fallback and shows «Weather» the same way.
        try {
          val fallback = Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION)
          fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          ctx.startActivity(fallback)
          true
        } catch (noSettingsPage: Exception) {
          false
        }
      }
    }

    /** The shared volume's root, e.g. /storage/emulated/0. */
    Function("getExternalStorageRoot") {
      val ctx = appContext.reactContext
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && ctx != null) {
        try {
          val manager = ctx.getSystemService(Context.STORAGE_SERVICE) as? StorageManager
          val path = manager?.primaryStorageVolume?.directory?.absolutePath
          if (!path.isNullOrEmpty()) {
            return@Function path
          }
        } catch (_: Exception) {
          // fall through to the classic path below
        }
      }
      Environment.getExternalStorageDirectory().absolutePath
    }

    /**
     * Free bytes on the volume that holds `path`.
     *
     * 8.3.1 — two things this must never do: read a `file://` uri as if it were
     * a filesystem path (StatFs then throws on a path that does not exist, and
     * every screen read «0 MB free» on a phone with 47 GB free), and throw at
     * all. Unmeasurable is Double.NaN; the JS layer turns that into «could not
     * measure» instead of a zero.
     */
    Function("getFreeBytesAtPath") { raw: String ->
      val target = nearestExistingParent(raw)
      if (target == null) {
        Double.NaN
      } else {
        try {
          StatFs(target.absolutePath).availableBytes.toDouble()
        } catch (_: Exception) {
          Double.NaN
        }
      }
    }
  }

  /** `/storage/emulated/0/…` and `file:///storage/emulated/0/…` both arrive here. */
  private fun toFilesystemPath(raw: String): String {
    val trimmed = raw.trim()
    return if (trimmed.startsWith("file://")) Uri.parse(trimmed).path ?: "" else trimmed
  }

  /**
   * The nearest existing folder at or above `rawPath`, confined to the shared
   * volume: StatFs throws on a missing path, and a path outside the volume must
   * never be measured as the destination.
   */
  private fun nearestExistingParent(rawPath: String): File? {
    val root = Environment.getExternalStorageDirectory()
    val path = toFilesystemPath(rawPath)
    if (path.isEmpty()) {
      return if (root.exists()) root else null
    }
    var file = File(path)
    if (!file.absolutePath.startsWith(root.absolutePath)) {
      return if (root.exists()) root else null
    }
    var guard = 0
    while (!file.exists() && guard < 64 && file.absolutePath != root.absolutePath) {
      file = file.parentFile ?: break
      guard += 1
    }
    if (file.exists()) {
      return file
    }
    return if (root.exists()) root else null
  }
}
