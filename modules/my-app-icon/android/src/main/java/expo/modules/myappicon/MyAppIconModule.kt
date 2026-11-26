package expo.modules.myappicon

import android.content.ComponentName
import android.content.pm.PackageManager
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Switches the launcher alias (icon + name only). Aliases are declared by the
 * withAppIcons config plugin: IconDefault, IconCalculator, IconNotes, IconWeather.
 */
class MyAppIconModule : Module() {
  private val keys = mapOf(
    "default" to "IconDefault",
    "calculator" to "IconCalculator",
    "notes" to "IconNotes",
    "weather" to "IconWeather",
  )

  override fun definition() = ModuleDefinition {
    Name("MyAppIcon")

    Function("getIcon") {
      val ctx = appContext.reactContext ?: return@Function "default"
      val pm = ctx.packageManager
      for ((key, name) in keys) {
        val state = pm.getComponentEnabledSetting(ComponentName(ctx.packageName, "${ctx.packageName}.$name"))
        val enabled = state == PackageManager.COMPONENT_ENABLED_STATE_ENABLED ||
          (state == PackageManager.COMPONENT_ENABLED_STATE_DEFAULT && key == "default")
        if (enabled) return@Function key
      }
      "default"
    }

    // Enables the chosen alias FIRST, then disables the others, so the app
    // never has zero launcher entries.
    Function("setIcon") { key: String ->
      val target = keys[key] ?: return@Function false
      val ctx = appContext.reactContext ?: return@Function false
      val pm = ctx.packageManager
      pm.setComponentEnabledSetting(
        ComponentName(ctx.packageName, "${ctx.packageName}.$target"),
        PackageManager.COMPONENT_ENABLED_STATE_ENABLED,
        PackageManager.DONT_KILL_APP,
      )
      for ((_, name) in keys) {
        if (name == target) continue
        pm.setComponentEnabledSetting(
          ComponentName(ctx.packageName, "${ctx.packageName}.$name"),
          PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
          PackageManager.DONT_KILL_APP,
        )
      }
      true
    }
  }
}
