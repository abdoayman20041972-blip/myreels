package expo.modules.mystorageaccess

import android.app.ActivityNotFoundException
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
      } catch (first: ActivityNotFoundException) {
        // Some OEM builds do not carry the per-app page; the global list is the
        // documented fallback and shows «Weather» the same way.
        try {
          val fallback = Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION)
          fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          ctx.startActivity(fallback)
          true
        } catch (second: ActivityNotFoundException) {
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

    /** Free bytes on the volume that holds `path` (nearest existing parent). */
    Function("getFreeBytesAtPath") { path: String ->
      val target = nearestExistingParent(path)
      val stat = StatFs(target.absolutePath)
      stat.availableBytes.toDouble()
    }
  }

  /** StatFs throws on a missing path, so walk up until something exists. */
  private fun nearestExistingParent(path: String): File {
    var file = File(path)
    var guard = 0
    while (!file.exists() && guard < 64) {
      file = file.parentFile ?: break
      guard += 1
    }
    return file
  }
}
