package app.ytlite.mobile

import android.content.Context
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import java.security.MessageDigest

/** The signed-in Google session: the YouTube cookies captured from the in-app login page. Kept only in this app's private storage. */
object Auth {
    private val sp get() = App.inst.getSharedPreferences("auth", Context.MODE_PRIVATE)
    var cookies by mutableStateOf("")
    var name by mutableStateOf("")
    var avatar by mutableStateOf("")
    val signedIn get() = cookies.contains("SAPISID=") || cookies.contains("__Secure-3PAPISID=")

    fun init() { cookies = sp.getString("cookies", "") ?: ""; name = sp.getString("name", "") ?: ""; avatar = sp.getString("avatar", "") ?: "" }
    fun signIn(c: String) { cookies = c; sp.edit().putString("cookies", c).apply(); Tube.reset() }
    fun profile(n: String, a: String) { name = n; avatar = a; sp.edit().putString("name", n).putString("avatar", a).apply() }
    fun signOut() {
        cookies = ""; name = ""; avatar = ""; sp.edit().clear().apply(); Tube.reset()
        android.webkit.CookieManager.getInstance().removeAllCookies(null); android.webkit.CookieManager.getInstance().flush()
    }

    private fun cookie(n: String): String? = cookies.split("; ").firstOrNull { it.startsWith("$n=") }?.substringAfter('=')
    private fun sha1(s: String) = MessageDigest.getInstance("SHA-1").digest(s.toByteArray()).joinToString("") { "%02x".format(it) }

    /** The Authorization header YouTube expects from a browser session (SAPISIDHASH of timestamp, cookie and origin). */
    fun authHeader(origin: String): String? {
        val ts = System.currentTimeMillis() / 1000
        val parts = listOf("SAPISIDHASH" to (cookie("SAPISID") ?: cookie("__Secure-3PAPISID")), "SAPISID1PHASH" to cookie("__Secure-1PAPISID"), "SAPISID3PHASH" to cookie("__Secure-3PAPISID"))
            .filter { it.second != null }.map { (k, sid) -> "$k ${ts}_${sha1("$ts $sid $origin")}" }
        return parts.joinToString(" ").ifEmpty { null }
    }
}
