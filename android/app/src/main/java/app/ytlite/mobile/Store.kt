package app.ytlite.mobile

import android.content.Context
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import kotlinx.coroutines.launch

/** A video as shown in lists. */
data class Vid(val id: String, val title: String, val channel: String, val chUrl: String = "", val thumb: String = "", val dur: Long = 0, val views: Long = -1, val ts: Long = 0)
data class Chan(val url: String, val name: String, val avatar: String = "")

fun Vid.toJson() = JSONObject().put("id", id).put("t", title).put("c", channel).put("cu", chUrl).put("th", thumb).put("d", dur).put("v", views).put("ts", ts)
fun JSONObject.toVid() = Vid(getString("id"), getString("t"), optString("c"), optString("cu"), optString("th"), optLong("d"), optLong("v", -1), optLong("ts"))
fun Chan.toJson() = JSONObject().put("u", url).put("n", name).put("a", avatar)
fun JSONObject.toChan() = Chan(getString("u"), optString("n"), optString("a"))

/** Everything that survives a restart. Small JSON blobs in SharedPreferences, plus downloaded files. */
object Store {
    private lateinit var ctx: Context
    private val sp get() = ctx.getSharedPreferences("ytlite", Context.MODE_PRIVATE)

    private var loadSeenLater = false
    val history = mutableStateListOf<Vid>()
    val following = mutableStateListOf<Chan>()
    val queue = mutableStateListOf<Vid>()
    val downloads = mutableStateListOf<Vid>()
    val searches = mutableStateListOf<String>()
    val newCounts = mutableStateOf<Map<String, Int>>(emptyMap())
    var quality = mutableStateOf(720)
    var accent = mutableStateOf(0xFFFF3E55L)
    val avatars = androidx.compose.runtime.mutableStateMapOf<String, String>()
    private val asked = HashSet<String>()
    var sponsor = mutableStateOf(true)
    var audioOnly = mutableStateOf(false)

    fun init(c: Context) {
        ctx = c; loadSeenLater = true
        fun <T> load(key: String, f: (JSONObject) -> T, into: MutableList<T>) {
            runCatching { val a = JSONArray(sp.getString(key, "[]")); for (i in 0 until a.length()) into.add(f(a.getJSONObject(i))) }
        }
        load("history", { it.toVid() }, history); load("queue", { it.toVid() }, queue); load("downloads", { it.toVid() }, downloads)
        load("following", { it.toChan() }, following)
        runCatching { val a = JSONArray(sp.getString("searches", "[]")); for (i in 0 until a.length()) searches.add(a.getString(i)) }
        quality.value = sp.getInt("quality", 720); sponsor.value = sp.getBoolean("sponsor", true); accent.value = sp.getLong("accent", 0xFFFF3E55L)
        runCatching { val o = JSONObject(sp.getString("avatars", "{}")!!); o.keys().forEach { avatars[it] = o.getString(it) } }
        downloads.removeAll { !file(it.id).exists() }; loadSeen()
    }
    private fun save() = sp.edit()
        .putString("history", JSONArray(history.map { it.toJson() }).toString())
        .putString("queue", JSONArray(queue.map { it.toJson() }).toString())
        .putString("downloads", JSONArray(downloads.map { it.toJson() }).toString())
        .putString("following", JSONArray(following.map { it.toJson() }).toString())
        .putString("searches", JSONArray(searches).toString())
        .putInt("quality", quality.value).putBoolean("sponsor", sponsor.value).putLong("accent", accent.value).apply()

    fun watched(v: Vid) { history.removeAll { it.id == v.id }; history.add(0, v); while (history.size > 300) history.removeLast(); save() }
    fun clearHistory() { history.clear(); save() }
    fun searched(q: String) { searches.remove(q); searches.add(0, q); while (searches.size > 12) searches.removeLast(); save() }
    fun clearSearches() { searches.clear(); save() }
    fun isFollowing(url: String) = following.any { it.url == url }
    fun toggleFollow(c: Chan) { if (!following.removeAll { it.url == c.url }) following.add(0, c); save() }
    fun enqueue(v: Vid) { if (queue.none { it.id == v.id }) queue.add(v); save() }
    fun playNext(v: Vid) { queue.removeAll { it.id == v.id }; queue.add(0, v); save() }
    var seen: Set<String> = emptySet()
    fun loadSeen() { seen = sp.getStringSet("seen", emptySet()) ?: emptySet() }
    fun markSeen(ids: Collection<String>) { seen = seen + ids; sp.edit().putStringSet("seen", seen.toSet()).apply() }
    fun dequeue(v: Vid) { queue.removeAll { it.id == v.id }; save() }
    fun moveQueue(from: Int, to: Int) { if (from in queue.indices && to in queue.indices) { queue.add(to, queue.removeAt(from)); save() } }
    fun popQueue(): Vid? { val v = queue.firstOrNull() ?: return null; queue.removeAt(0); save(); return v }
    fun setQuality(q: Int) { quality.value = q; save() }
    fun setSponsor(b: Boolean) { sponsor.value = b; save() }

    fun dir(): File = File(ctx.getExternalFilesDir(null) ?: ctx.filesDir, "downloads").apply { mkdirs() }
    fun file(id: String): File = dir().listFiles()?.firstOrNull { it.nameWithoutExtension == id && !it.name.endsWith(".part") } ?: File(dir(), "$id.mp4")
    fun addDownload(v: Vid) { downloads.removeAll { it.id == v.id }; downloads.add(0, v); save() }
    fun removeDownload(v: Vid) { downloads.removeAll { it.id == v.id }; file(v.id).delete(); save() }
    fun diskBytes() = dir().listFiles()?.sumOf { it.length() } ?: 0L
    fun freeBytes() = dir().usableSpace
}

fun Store.setAccent(c: Long) { accent.value = c; sponsor.value = sponsor.value; setSponsor(sponsor.value) }
fun Store.avatarFor(chUrl: String): String = avatars[chUrl] ?: ""
fun Store.cacheAvatar(chUrl: String, url: String?) {
    if (chUrl.isEmpty() || url.isNullOrEmpty() || avatars[chUrl] == url) return
    avatars[chUrl] = url
    App.inst.getSharedPreferences("ytlite", android.content.Context.MODE_PRIVATE).edit().putString("avatars", JSONObject(avatars.toMap() as Map<*, *>).toString()).apply()
}
private val askedAvatars = HashSet<String>()
/** Quietly look up channel pictures for videos on screen (like the desktop app does), a few at a time. */
fun Store.wantAvatars(vs: List<Vid>) {
    vs.map { it.chUrl }.filter { it.isNotEmpty() && it !in avatars && askedAvatars.add(it) }.take(8).forEach { u ->
        App.scope.launch { runCatching { Yt.avatar(u) }.getOrNull()?.let { cacheAvatar(u, it) } }
    }
}

/** Follow locally, and when signed in also subscribe on the YouTube account. */
fun Store.follow(c: Chan) {
    toggleFollow(c)
    if (Auth.signedIn) {
        val id = c.url.substringAfter("/channel/", "")
        if (id.startsWith("UC")) App.scope.launch { runCatching { Tube.subscribe(id, isFollowing(c.url)) }.onFailure { Ui.toast = "Couldn't update your YouTube subscription" } }
    }
}
