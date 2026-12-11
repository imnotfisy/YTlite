package app.ytlite.mobile

import androidx.compose.runtime.mutableStateMapOf
import kotlinx.coroutines.launch
import okhttp3.Request
import java.io.File

/** Offline downloads. Limited only by free disk space (keeps 1 GB free). */
object Dl {
    val progress = mutableStateMapOf<String, Float>()
    private const val RESERVE = 1L shl 30
    @Volatile var mode = 0   // download strategy, switchable from the debug receiver while we tune it
    private const val ANDROID_UA = "com.google.android.youtube/19.44.38 (Linux; U; Android 14; en_US) gzip"
    private const val CHUNK = 8L shl 20   // YouTube throttles one long request; ranged chunks run at full speed

    fun start(v: Vid, audio: Boolean) {
        if (progress.containsKey(v.id)) return
        if (Store.downloads.any { it.id == v.id }) { Ui.toast = "Already downloaded"; return }
        if (Store.freeBytes() < RESERVE) { Ui.toast = "Not enough free space"; return }
        progress[v.id] = 0f; Ui.toast = "Downloading “${v.title.take(40)}”"
        App.scope.launch {
            val part = File(Store.dir(), "${v.id}.part")
            try {
                val info = Yt.watch(v.id).info
                val a = info.audioStreams.filter { it.isUrl }.sortedWith(compareByDescending<org.schabi.newpipe.extractor.stream.AudioStream> { it.format?.suffix == "m4a" }.thenByDescending { it.averageBitrate }).firstOrNull()
                val m = info.videoStreams.filter { it.isUrl }.maxByOrNull { it.height }
                val (url, ext) = if (audio || m == null) {
                    val s = a ?: error("no stream"); s.content to (s.format?.suffix ?: "m4a")
                } else m.content to (m.format?.suffix ?: "mp4")
                var pos = 0L; var total = Regex("[?&]clen=(\\d+)").find(url)?.groupValues?.get(1)?.toLongOrNull() ?: -1L
                val t0 = System.currentTimeMillis()
                android.util.Log.d("YTDL", "start mode=$mode total=$total url=${url.take(90)}")
                part.outputStream().use { o ->
                    val buf = ByteArray(64 * 1024)
                    while (total < 0 || pos < total) {
                        val end = pos + CHUNK - 1
                        val u = if (mode == 1) url + (if ("?" in url) "&" else "?") + "range=$pos-$end" else url
                        val rb = Request.Builder().url(u).header("User-Agent", if (mode == 2) ANDROID_UA else Net.UA)
                        if (mode != 1) rb.header("Range", "bytes=$pos-$end")
                        val c0 = System.currentTimeMillis(); val p0 = pos
                        Net.client.newCall(rb.build()).execute().use { r ->
                            if (!r.isSuccessful) error("HTTP ${r.code}")
                            val body = r.body ?: error("empty response")
                            val cr = r.header("Content-Range")
                            if (cr != null) total = cr.substringAfter("/").toLongOrNull() ?: total else if (total < 0) total = pos + body.contentLength()
                            if (pos == 0L && Store.freeBytes() - total < RESERVE) error("Not enough free space")
                            body.byteStream().use { i ->
                                var n: Int
                                while (i.read(buf).also { n = it } > 0) { o.write(buf, 0, n); pos += n; if (total > 0) progress[v.id] = pos.toFloat() / total }
                            }
                            android.util.Log.d("YTDL", "chunk code=${r.code} bytes=${pos - p0} ms=${System.currentTimeMillis() - c0} total=$total")
                        }
                        if (pos == p0) error("no progress")
                    }
                }
                android.util.Log.d("YTDL", "done ${pos} bytes in ${System.currentTimeMillis() - t0} ms")
                part.renameTo(File(Store.dir(), "${v.id}.$ext")); Store.addDownload(v); Ui.toast = "Downloaded “${v.title.take(40)}”"
            } catch (e: Exception) { part.delete(); Ui.toast = "Download failed: ${e.message?.take(60)}" }
            finally { progress.remove(v.id) }
        }
    }
}
