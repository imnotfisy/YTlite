package app.ytlite.mobile

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.schabi.newpipe.extractor.InfoItem
import org.schabi.newpipe.extractor.Page
import org.schabi.newpipe.extractor.ServiceList
import org.schabi.newpipe.extractor.channel.ChannelInfo
import org.schabi.newpipe.extractor.channel.tabs.ChannelTabInfo
import org.schabi.newpipe.extractor.stream.StreamInfo
import org.schabi.newpipe.extractor.stream.StreamInfoItem
import org.schabi.newpipe.extractor.stream.StreamType

data class PageOf<T>(val items: List<T>, val next: Page?)
data class Watch(val vid: Vid, val info: StreamInfo)
data class ChannelData(val chan: Chan, val subs: Long, val description: String, val banner: String, val videos: PageOf<Vid>)

/** All the network work: search, trending, video info, channels. Runs on IO threads. */
object Yt {
    private val yt get() = ServiceList.YouTube
    fun idOf(url: String): String = url.substringAfter("v=", "").substringBefore('&').ifEmpty { url.substringAfterLast('/').substringBefore('?') }

    private fun StreamInfoItem.vid() = Vid(
        idOf(url), name, uploaderName ?: "", uploaderUrl ?: "",
        thumbnails.firstOrNull()?.url ?: "https://i.ytimg.com/vi/${idOf(url)}/mqdefault.jpg", duration, viewCount,
        runCatching { uploadDate?.offsetDateTime()?.toEpochSecond() ?: 0L }.getOrDefault(0L))

    private fun items(l: List<InfoItem>): List<Vid> = l.filterIsInstance<StreamInfoItem>().filter { !it.isShortFormContent && it.streamType != StreamType.LIVE_STREAM || it.streamType == StreamType.LIVE_STREAM }.map { it.vid() }

    suspend fun trending(): PageOf<Vid> = withContext(Dispatchers.IO) {
        val k = yt.kioskList.getDefaultKioskExtractor(null); k.fetchPage()
        val p = k.initialPage; PageOf(items(p.items), p.nextPage)
    }

    /** `filter` is one of: all, videos, music(none), live. */
    suspend fun search(q: String, page: Page? = null, sort: String = "relevance"): PageOf<Vid> = withContext(Dispatchers.IO) {
        val ex = yt.getSearchExtractor(q, listOf("videos"), "")
        ex.fetchPage()
        val p = if (page == null) ex.initialPage else ex.getPage(page)
        PageOf(items(p.items), p.nextPage)
    }

    suspend fun suggest(q: String): List<String> = withContext(Dispatchers.IO) {
        runCatching { yt.suggestionExtractor.suggestionList(q) }.getOrDefault(emptyList())
    }

    suspend fun watch(id: String): Watch = withContext(Dispatchers.IO) {
        val info = StreamInfo.getInfo("https://www.youtube.com/watch?v=$id")
        Watch(Vid(id, info.name, info.uploaderName ?: "", info.uploaderUrl ?: "", info.thumbnails.firstOrNull()?.url ?: "", info.duration, info.viewCount), info)
    }

    fun related(info: StreamInfo): List<Vid> = items(info.relatedItems)

    suspend fun channel(url: String): ChannelData = withContext(Dispatchers.IO) {
        val c = ChannelInfo.getInfo(url)
        val tab = c.tabs.firstOrNull { it.contentFilters.contains("videos") } ?: c.tabs.firstOrNull()
        val vids = if (tab != null) ChannelTabInfo.getInfo(yt, tab).let { PageOf(items(it.relatedItems), it.nextPage) } else PageOf(emptyList(), null)
        ChannelData(Chan(c.url, c.name, c.avatars.firstOrNull()?.url ?: ""), c.subscriberCount, c.description ?: "", c.banners.firstOrNull()?.url ?: "", vids)
    }

    /** Newest uploads of a channel, for the Following feed. */
    suspend fun latest(url: String): List<Vid> = runCatching { channel(url).videos.items.take(6) }.getOrDefault(emptyList())

    /** SponsorBlock: [start,end] seconds of sponsor-type segments. */
    suspend fun sponsorSegments(id: String): List<Pair<Double, Double>> = withContext(Dispatchers.IO) {
        runCatching {
            val u = "https://sponsor.ajay.app/api/skipSegments?videoID=$id&categories=%5B%22sponsor%22%2C%22selfpromo%22%2C%22intro%22%2C%22outro%22%2C%22interaction%22%5D"
            val r = Net.client.newCall(okhttp3.Request.Builder().url(u).build()).execute().use { if (it.code == 200) it.body?.string() else null } ?: return@runCatching emptyList()
            val a = JSONArray(r); (0 until a.length()).map { val s = a.getJSONObject(it).getJSONArray("segment"); s.getDouble(0) to s.getDouble(1) }
        }.getOrDefault(emptyList())
    }
}

/** Next page of a channel's videos tab. */
suspend fun Yt.channelMore(url: String, page: org.schabi.newpipe.extractor.Page): PageOf<Vid> = withContext(Dispatchers.IO) {
    val c = ChannelInfo.getInfo(url)
    val tab = c.tabs.firstOrNull { it.contentFilters.contains("videos") } ?: c.tabs.first()
    val ex = org.schabi.newpipe.extractor.ServiceList.YouTube.getChannelTabExtractor(tab); ex.fetchPage()
    val p = ex.getPage(page)
    PageOf(p.items.filterIsInstance<StreamInfoItem>().map { s -> Vid(Yt.idOf(s.url), s.name, s.uploaderName ?: "", s.uploaderUrl ?: "", s.thumbnails.firstOrNull()?.url ?: "", s.duration, s.viewCount, runCatching { s.uploadDate?.offsetDateTime()?.toEpochSecond() ?: 0L }.getOrDefault(0L)) }, p.nextPage)
}

suspend fun Yt.avatar(url: String): String? = withContext(Dispatchers.IO) { ChannelInfo.getInfo(url).avatars.firstOrNull()?.url }
