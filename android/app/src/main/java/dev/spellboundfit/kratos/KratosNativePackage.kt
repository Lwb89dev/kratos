package dev.spellboundfit.kratos

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

/**
 * Registers Kratos's pure-AOSP Android native modules (zero Google Play Services / Firebase).
 */
class KratosNativePackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(
      KratosLocationModule(reactContext),
      KratosNotificationModule(reactContext),
      KratosCryptoModule(reactContext),
      KratosWatchLinkModule(reactContext),
    )

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}
