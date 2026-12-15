package dev.spellboundfit.kratos

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.io.File
import java.nio.ByteBuffer
import java.nio.charset.CodingErrorAction
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Hardware-backed AndroidKeyStore AES-256-GCM encrypted vault for Kratos.
 *
 * Adapted from Roadstr's NativeRoadTestProtectedPreferences pattern:
 * - SecretKey lives strictly inside AndroidKeyStore (never exported to JS or disk).
 * - Every write generates a fresh random 12-byte GCM nonce with 128-bit auth tag
 *   and AAD bound to the vault namespace + entry key.
 * - Large workout histories and full recorded GPS routes are persisted as encrypted
 *   files in `filesDir/kratos_vault/` (avoiding Android SharedPreferences/SQLite
 *   2MB cursor limits while keeping all coordinates & telemetry encrypted at rest).
 */
class KratosCryptoModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  companion object {
    const val MODULE_NAME = "KratosCrypto"
    private const val ANDROID_KEYSTORE = "AndroidKeyStore"
    private const val KEY_ALIAS = "kratos_vault_aes256_gcm_v1"
    private const val TRANSFORMATION = "AES/GCM/NoPadding"
    private const val ENVELOPE_PREFIX = "kgcm1:"
    private const val FORMAT_VERSION: Byte = 1
    private const val NONCE_BYTES = 12
    private const val TAG_BITS = 128
    private const val MIN_ENVELOPE_BYTES = 1 + NONCE_BYTES + TAG_BITS / 8
    private const val MAX_PLAINTEXT_BYTES = 16 * 1024 * 1024 // 16 MB per vault file
    private const val MAX_KEY_LENGTH = 256
    private val FILE_KEY_PATTERN = Regex("^[A-Za-z0-9._:-]{1,128}$")
    private val KEYSTORE_LOCK = Any()
    private val VAULT_IO_LOCK = Any()
  }

  override fun getName(): String = MODULE_NAME

  private fun hardenOwnerOnly(file: File, isDir: Boolean = false) {
    file.setReadable(false, false)
    file.setWritable(false, false)
    file.setExecutable(false, false)
    file.setReadable(true, true)
    file.setWritable(true, true)
    if (isDir) {
      file.setExecutable(true, true)
    }
  }

  private fun vaultDir(): File {
    val dir = File(reactContext.applicationContext.filesDir, "kratos_vault")
    if (!dir.exists()) {
      dir.mkdirs()
    }
    hardenOwnerOnly(dir, isDir = true)
    return dir
  }

  private fun safeFileFor(key: String): File {
    require(FILE_KEY_PATTERN.matches(key)) { "Invalid vault file key" }
    val sanitized = key.replace(":", "_")
    val dir = vaultDir().canonicalFile
    val target = File(dir, "$sanitized.enc").canonicalFile
    require(target.parentFile == dir) { "Vault path escape rejected" }
    return target
  }

  private fun validateCryptoKey(key: String) {
    require(key.isNotEmpty() && key.length <= MAX_KEY_LENGTH && !key.contains('\u0000')) {
      "Invalid crypto key"
    }
  }

  private fun associatedData(key: String): ByteArray =
    "kratos-encrypted-vault-v1\u0000$key".toByteArray(Charsets.UTF_8)

  private fun getOrCreateKey(): SecretKey = synchronized(KEYSTORE_LOCK) {
    val ks = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
    (ks.getKey(KEY_ALIAS, null) as? SecretKey)?.let { return@synchronized it }
    val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE)
    generator.init(
      KeyGenParameterSpec.Builder(
        KEY_ALIAS,
        KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
      )
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .setKeySize(256)
        .setRandomizedEncryptionRequired(true)
        .build(),
    )
    generator.generateKey()
  }

  private fun existingKey(): SecretKey = synchronized(KEYSTORE_LOCK) {
    val ks = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
    ks.getKey(KEY_ALIAS, null) as? SecretKey
      ?: error("Kratos Keystore key is unavailable")
  }

  private fun encryptString(key: String, value: String): String {
    val plaintext = value.toByteArray(Charsets.UTF_8)
    require(plaintext.size <= MAX_PLAINTEXT_BYTES) { "Vault payload too large" }
    try {
      val cipher = Cipher.getInstance(TRANSFORMATION)
      cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey())
      cipher.updateAAD(associatedData(key))
      val nonce = cipher.iv
      check(nonce.size == NONCE_BYTES) { "Unexpected GCM nonce length" }
      val ciphertext = cipher.doFinal(plaintext)
      val envelope = ByteBuffer.allocate(1 + NONCE_BYTES + ciphertext.size)
        .put(FORMAT_VERSION)
        .put(nonce)
        .put(ciphertext)
        .array()
      return ENVELOPE_PREFIX + Base64.encodeToString(envelope, Base64.NO_WRAP)
    } finally {
      plaintext.fill(0)
    }
  }

  private fun decryptString(key: String, stored: String): String {
    require(stored.startsWith(ENVELOPE_PREFIX)) { "Invalid vault envelope prefix" }
    val envelope = Base64.decode(stored.removePrefix(ENVELOPE_PREFIX), Base64.NO_WRAP)
    require(envelope.size >= MIN_ENVELOPE_BYTES) { "Truncated vault envelope" }
    val buffer = ByteBuffer.wrap(envelope)
    require(buffer.get() == FORMAT_VERSION) { "Unsupported vault envelope version" }
    val nonce = ByteArray(NONCE_BYTES).also(buffer::get)
    val ciphertext = ByteArray(buffer.remaining()).also(buffer::get)
    val cipher = Cipher.getInstance(TRANSFORMATION)
    cipher.init(Cipher.DECRYPT_MODE, existingKey(), GCMParameterSpec(TAG_BITS, nonce))
    cipher.updateAAD(associatedData(key))
    val plaintext = cipher.doFinal(ciphertext)
    return try {
      Charsets.UTF_8.newDecoder()
        .onMalformedInput(CodingErrorAction.REPORT)
        .onUnmappableCharacter(CodingErrorAction.REPORT)
        .decode(ByteBuffer.wrap(plaintext))
        .toString()
    } finally {
      plaintext.fill(0)
    }
  }

  @ReactMethod
  fun encrypt(key: String, plaintext: String, promise: Promise) {
    try {
      validateCryptoKey(key)
      promise.resolve(encryptString(key, plaintext))
    } catch (e: Exception) {
      promise.reject("E_ENCRYPT", e.message, e)
    }
  }

  @ReactMethod
  fun decrypt(key: String, ciphertext: String, promise: Promise) {
    try {
      validateCryptoKey(key)
      promise.resolve(decryptString(key, ciphertext))
    } catch (e: Exception) {
      promise.reject("E_DECRYPT", e.message, e)
    }
  }

  @ReactMethod
  fun writeVaultItem(key: String, plaintext: String, promise: Promise) {
    try {
      val encrypted = encryptString(key, plaintext)
      synchronized(VAULT_IO_LOCK) {
        val file = safeFileFor(key)
        val tmp = File(file.parentFile, "${file.name}.${System.nanoTime()}.tmp")
        try {
          tmp.writeText(encrypted, Charsets.UTF_8)
          hardenOwnerOnly(tmp)
          if (!tmp.renameTo(file)) {
            file.writeText(encrypted, Charsets.UTF_8)
            tmp.delete()
          }
          hardenOwnerOnly(file)
        } finally {
          if (tmp.exists()) tmp.delete()
        }
      }
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("E_VAULT_WRITE", e.message, e)
    }
  }

  @ReactMethod
  fun readVaultItem(key: String, promise: Promise) {
    try {
      val stored = synchronized(VAULT_IO_LOCK) {
        val file = safeFileFor(key)
        if (!file.exists()) return@synchronized null
        file.readText(Charsets.UTF_8)
      }
      if (stored == null) {
        promise.resolve(null)
        return
      }
      promise.resolve(decryptString(key, stored))
    } catch (e: Exception) {
      promise.reject("E_VAULT_READ", e.message, e)
    }
  }

  @ReactMethod
  fun deleteVaultItem(key: String, promise: Promise) {
    try {
      synchronized(VAULT_IO_LOCK) {
        val file = safeFileFor(key)
        if (file.exists()) file.delete()
      }
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("E_VAULT_DELETE", e.message, e)
    }
  }
}
