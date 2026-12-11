package app.ytlite.mobile

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import org.schabi.newpipe.extractor.Page

data class Plist(val id: String, val title: String, val thumb: String, val count: String)
class Parsed(val videos: List<Vid>, val token: String?, val channels: List<Chan>, val playlists: List<Plist>)

/** Talks to YouTube's own web API with the signed-in session: personalised feeds, subscriptions, history, and account actions. */
object Tube {
    private const val ORIGIN = "https://www.youtube.com"
    private const val UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    private var version = "2.20251201.01.00"
    private var visitor = ""
    private var ready = false
    fun reset() { ready = false; visitor = "" }

    private suspend fun init() = withContext(Dispatchers.IO) {
        if (ready) return@withContext
        runCatching {
            val html = Net.client.newCall(Request.Builder().url("$ORIGIN/").header("User-Agent", UA).header("Cookie", Auth.cookies).header("Accept-Language", "en-US,en;q=0.9").build()).execute().use { it.body?.string() ?: "" }
            Regex("\"INNERTUBE_CONTEXT_CLIENT_VERSION\":\"([^\"]+)\"").find(html)?.let { version = it.groupValues[1] }
            Regex("\"VISITOR_DATA\":\"([^\"]+)\"").find(html)?.let { visitor = it.groupValues[1] }
        }
        ready = true
    }

    suspend fun call(endpoint: String, body: JSONObject): JSONObject = withContext(Dispatchers.IO) {
        init()
        body.put("context", JSONObject().put("client", JSONObject().put("clientName", "WEB").put("clientVersion", version).put("hl", "en").put("gl", "US").put("visitorData", visitor)))
        val b = Request.Builder().url("$ORIGIN/youtubei/v1/$endpoint?prettyPrint=false").post(body.toString().toRequestBody("application/json".toMediaType()))
            .header("User-Agent", UA).header("Origin", ORIGIN).header("X-Origin", ORIGIN).header("X-Youtube-Client-Name", "1").header("X-Youtube-Client-Version", version).header("X-Goog-AuthUser", "0")
        if (Auth.signedIn) { b.header("Cookie", Auth.cookies); Auth.authHeader(ORIGIN)?.let { b.header("Authorization", it) } }
        Net.client.newCall(b.build()).execute().use { r ->
            val t = r.body?.string() ?: ""
            if (!r.isSuccessful) error("YouTube said ${r.code}")
            JSONObject(t)
        }
    }

    // ------------------------------------------------------------------ reading
    suspend fun browse(id: String): Parsed = parse(call("browse", JSONObject().put("browseId", id)))
    suspend fun more(token: String): Parsed = parse(call("browse", JSONObject().put("continuation", token)))
    fun page(p: Parsed) = PageOf(p.videos, p.token?.let { Page(it) })

    suspend fun account(): Pair<String, String>? = runCatching {
        val j = call("account/accounts_list", JSONObject())
        var out: Pair<String, String>? = null
        walk(j) { k, o -> if (k == "accountItem" && out == null) out = txt(o.optJSONObject("accountName")) to (o.optJSONObject("accountPhoto")?.optJSONArray("thumbnails")?.let { a -> a.optJSONObject(a.length() - 1)?.optString("url") } ?: "") }
        out
    }.getOrNull()

    // ------------------------------------------------------------------ writing
    suspend fun subscribe(channelId: String, on: Boolean) { call(if (on) "subscription/subscribe" else "subscription/unsubscribe", JSONObject().put("channelIds", JSONArray().put(channelId))) }
    suspend fun like(videoId: String, on: Boolean) { call(if (on) "like/like" else "like/removelike", JSONObject().put("target", JSONObject().put("videoId", videoId))) }
    suspend fun watchLater(videoId: String) { call("browse/edit_playlist", JSONObject().put("playlistId", "WL").put("actions", JSONArray().put(JSONObject().put("action", "ACTION_ADD_VIDEO").put("addedVideoId", videoId)))) }

    /** Registers a watch in the account history the way the website does: ask the player for its tracking URL, then ping it. */
    suspend fun markWatched(videoId: String) = withContext(Dispatchers.IO) {
        runCatching {
            val j = call("player", JSONObject().put("videoId", videoId).put("contentCheckOk", true).put("racyCheckOk", true))
            val base = j.optJSONObject("playbackTracking")?.optJSONObject("videostatsPlaybackUrl")?.optString("baseUrl") ?: return@runCatching
            val cpn = (1..16).map { "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_".random() }.joinToString("")
            val url = "$base&ver=2&cpn=$cpn&cmt=0&el=detailpage&st=0&et=5&state=playing"
            Net.client.newCall(Request.Builder().url(url).header("User-Agent", UA).header("Cookie", Auth.cookies).build()).execute().close()
        }
    }

    // ------------------------------------------------------------------ parsing
    private fun walk(n: Any?, f: (String, JSONObject) -> Unit) {
        when (n) {
            is JSONObject -> for (k in n.keys()) { val v = n.opt(k); if (v is JSONObject) f(k, v); walk(v, f) }
            is JSONArray -> for (i in 0 until n.length()) walk(n.opt(i), f)
        }
    }
    private fun strings(n: Any?, key: String, out: MutableList<String> = ArrayList()): List<String> {
        when (n) { is JSONObject -> for (k in n.keys()) { val v = n.opt(k); if (k == key && v is String) out.add(v) else strings(v, key, out) }; is JSONArray -> for (i in 0 until n.length()) strings(n.opt(i), key, out) }
        return out
    }
    private fun txt(o: JSONObject?): String {
        if (o == null) return ""
        o.optString("simpleText").takeIf { it.isNotEmpty() }?.let { return it }
        o.optString("content").takeIf { it.isNotEmpty() }?.let { return it }
        return o.optJSONArray("runs")?.let { a -> (0 until a.length()).joinToString("") { a.getJSONObject(it).optString("text") } } ?: ""
    }
    private fun dur(s: String): Long = if (!Regex("^\\d+(:\\d{2})+$").matches(s.trim())) 0 else s.trim().split(":").fold(0L) { a, p -> a * 60 + p.toLong() }
    private fun count(s: String): Long {
        val m = Regex("([\\d.,]+)\\s*([KMB]?)").find(s) ?: return if (s.startsWith("No", true)) 0 else -1
        val v = m.groupValues[1].replace(",", "").toDoubleOrNull() ?: return -1
        return (v * when (m.groupValues[2]) { "K" -> 1e3; "M" -> 1e6; "B" -> 1e9; else -> 1.0 }).toLong()
    }
    private fun ago(s: String): Long {
        val m = Regex("(\\d+)\\s+(second|minute|hour|day|week|month|year)").find(s) ?: return 0
        val unit = mapOf("second" to 1L, "minute" to 60L, "hour" to 3600L, "day" to 86400L, "week" to 604800L, "month" to 2592000L, "year" to 31536000L)[m.groupValues[2]]!!
        return System.currentTimeMillis() / 1000 - m.groupValues[1].toLong() * unit
    }
    private fun chUrl(o: JSONObject?): String = strings(o, "browseId").firstOrNull { it.startsWith("UC") }?.let { "https://www.youtube.com/channel/$it" } ?: ""
    private fun lastThumb(o: JSONObject?): String = o?.optJSONArray("thumbnails")?.let { a -> a.optJSONObject(a.length() - 1)?.optString("url") }?.let { if (it.startsWith("//")) "https:$it" else it } ?: ""

    fun parse(root: JSONObject): Parsed {
        val videos = LinkedHashMap<String, Vid>(); val chans = LinkedHashMap<String, Chan>(); val pls = LinkedHashMap<String, Plist>(); var token: String? = null
        val renderers = setOf("videoRenderer", "gridVideoRenderer", "compactVideoRenderer", "playlistVideoRenderer", "playlistPanelVideoRenderer")
        walk(root) { k, o ->
            when {
                k in renderers -> {
                    val id = o.optString("videoId"); val title = txt(o.optJSONObject("title"))
                    if (id.isNotEmpty() && title.isNotEmpty()) {
                        val by = o.optJSONObject("ownerText") ?: o.optJSONObject("longBylineText") ?: o.optJSONObject("shortBylineText")
                        videos.putIfAbsent(id, Vid(id, title, txt(by), chUrl(by), lastThumb(o.optJSONObject("thumbnail")).ifEmpty { "https://i.ytimg.com/vi/$id/mqdefault.jpg" },
                            dur(txt(o.optJSONObject("lengthText"))), count(txt(o.optJSONObject("viewCountText"))), ago(txt(o.optJSONObject("publishedTimeText")))))
                    }
                }
                k == "lockupViewModel" -> {
                    val id = o.optString("contentId"); val type = o.optString("contentType")
                    val meta = o.optJSONObject("metadata")?.optJSONObject("lockupMetadataViewModel"); val title = txt(meta?.optJSONObject("title"))
                    val parts = strings(meta?.optJSONObject("metadata"), "content")
                    val thumb = strings(o.optJSONObject("contentImage"), "url").firstOrNull() ?: ""
                    if (id.isNotEmpty() && title.isNotEmpty()) when {
                        type.endsWith("VIDEO") -> {
                            val all = strings(o.optJSONObject("contentImage"), "text")
                            videos.putIfAbsent(id, Vid(id, title, parts.firstOrNull() ?: "", chUrl(meta), thumb.ifEmpty { "https://i.ytimg.com/vi/$id/mqdefault.jpg" },
                                all.map { dur(it) }.firstOrNull { it > 0 } ?: 0, count(parts.firstOrNull { it.contains("view", true) } ?: ""), ago(parts.firstOrNull { it.contains("ago") } ?: "")))
                        }
                        type.endsWith("PLAYLIST") || type.endsWith("PODCAST") -> pls.putIfAbsent(id, Plist(id, title, thumb, strings(o.optJSONObject("contentImage"), "text").firstOrNull { it.contains("video", true) } ?: ""))
                    }
                }
                k == "playlistRenderer" || k == "gridPlaylistRenderer" -> {
                    val id = o.optString("playlistId"); if (id.isNotEmpty()) pls.putIfAbsent(id, Plist(id, txt(o.optJSONObject("title")), lastThumb(o.optJSONObject("thumbnail") ?: o.optJSONArray("thumbnails")?.optJSONObject(0)), txt(o.optJSONObject("videoCountText"))))
                }
                k == "channelRenderer" || k == "gridChannelRenderer" -> {
                    val id = o.optString("channelId"); if (id.isNotEmpty()) chans.putIfAbsent(id, Chan("https://www.youtube.com/channel/$id", txt(o.optJSONObject("title")), lastThumb(o.optJSONObject("thumbnail"))))
                }
                k == "continuationItemRenderer" -> strings(o, "token").firstOrNull()?.let { token = it }
            }
        }
        return Parsed(videos.values.toList(), token, chans.values.toList(), pls.values.toList())
    }
}
