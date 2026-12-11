package app.ytlite.mobile

import android.content.ComponentName
import android.net.Uri
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.media3.common.*
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.hls.HlsMediaSource
import androidx.media3.exoplayer.source.MediaSource
import androidx.media3.exoplayer.source.MergingMediaSource
import androidx.media3.exoplayer.source.ProgressiveMediaSource
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import kotlinx.coroutines.*
import org.schabi.newpipe.extractor.stream.StreamType

/** UI-facing state for the one global player; the ExoPlayer itself is shared with [PlaybackService]. */
object Ui { var toast by mutableStateOf<String?>(null) }

object Player {
    val exo: ExoPlayer by lazy {
        ExoPlayer.Builder(App.inst)
            .setAudioAttributes(AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build(), true)
            .setHandleAudioBecomingNoisy(true).setWakeMode(C.WAKE_MODE_NETWORK).build()
            .also { it.addListener(listener) }
    }
    var cur by mutableStateOf<Vid?>(null)
    var watch by mutableStateOf<Watch?>(null)
    var related by mutableStateOf<List<Vid>>(emptyList())
    var loading by mutableStateOf(false)
    var error by mutableStateOf<String?>(null)
    var expanded by mutableStateOf(false)
    var heights by mutableStateOf<List<Int>>(emptyList())
    var height by mutableStateOf(0)            // 0 = audio only
    var playing by mutableStateOf(false)
    var audioOnly by mutableStateOf(false)
    var sleepAt by mutableStateOf(0L)           // epoch ms, 0 = off
    var sleepEnd by mutableStateOf(false)       // stop at end of video
    private var job: Job? = null
    private var sponsorJob: Job? = null
    private var ctrl: Any? = null
    private val main = CoroutineScope(Dispatchers.Main + SupervisorJob())

    private val listener = object : Player.Listener {
        override fun onIsPlayingChanged(isPlaying: Boolean) { playing = isPlaying }
        override fun onPlaybackStateChanged(state: Int) { if (state == androidx.media3.common.Player.STATE_ENDED) next() }
        override fun onPlayerError(e: PlaybackException) { error = "Playback failed (${e.errorCodeName}). Tap to retry."; loading = false }
    }

    private fun ensureService() {
        if (ctrl != null) return
        val t = SessionToken(App.inst, ComponentName(App.inst, PlaybackService::class.java))
        ctrl = MediaController.Builder(App.inst, t).buildAsync()   // binding keeps the service (and its notification) alive
    }

    fun open(v: Vid, expand: Boolean = true) {
        ensureService()
        cur = v; expanded = expand; error = null; loading = true; watch = null; related = emptyList()
        Store.watched(v); job?.cancel(); sponsorJob?.cancel()
        job = main.launch {
            try {
                val w = Yt.watch(v.id); watch = w; cur = w.vid; related = Yt.related(w.info)
                val live = w.info.streamType == StreamType.LIVE_STREAM
                val vs = w.info.videoOnlyStreams.filter { it.isUrl }.map { it.height } + w.info.videoStreams.filter { it.isUrl }.map { it.height }
                heights = if (live) emptyList() else vs.filter { it >= 144 }.distinct().sorted()
                audioOnly = Store.audioOnly.value
                height = if (audioOnly) 0 else heights.lastOrNull { it <= Store.quality.value } ?: heights.firstOrNull() ?: 0
                prepare(0)
                startSponsor(v.id)
                if (Auth.signedIn) App.scope.launch { Tube.markWatched(v.id) }
            } catch (e: CancellationException) { throw e } catch (e: Exception) {
                error = e.message?.take(120) ?: "Couldn't load this video."; loading = false
            }
        }
    }

    fun retry() { cur?.let { open(it, expanded) } }

    fun setQuality(h: Int) { height = h; audioOnly = h == 0; val p = exo.currentPosition; prepare(p) }
    fun toggleAudio() { setQuality(if (audioOnly) heights.lastOrNull { it <= Store.quality.value } ?: heights.lastOrNull() ?: 0 else 0) }

    private fun prepare(startMs: Long) {
        val w = watch ?: return
        loading = true
        try {
            exo.setMediaSource(buildSource(w, height), startMs)
            exo.prepare(); exo.playWhenReady = true
        } catch (e: Exception) { error = e.message?.take(120) ?: "Couldn't start playback." }
        loading = false
    }

    private fun buildSource(w: Watch, h: Int): MediaSource {
        val md = MediaMetadata.Builder().setTitle(w.vid.title).setArtist(w.vid.channel).setArtworkUri(Uri.parse(w.vid.thumb)).build()
        fun item(u: Uri) = MediaItem.Builder().setUri(u).setMediaMetadata(md).build()
        val local = Store.file(w.vid.id)
        if (local.exists()) return ProgressiveMediaSource.Factory(DefaultDataSource.Factory(App.inst)).createMediaSource(item(Uri.fromFile(local)))
        val dsf = DefaultHttpDataSource.Factory().setUserAgent(Net.UA).setAllowCrossProtocolRedirects(true)
        val psf = ProgressiveMediaSource.Factory(dsf)
        val info = w.info
        if (info.streamType == StreamType.LIVE_STREAM && !info.hlsUrl.isNullOrEmpty()) return HlsMediaSource.Factory(dsf).createMediaSource(item(Uri.parse(info.hlsUrl)))
        val audio = info.audioStreams.filter { it.isUrl }.sortedWith(compareByDescending<org.schabi.newpipe.extractor.stream.AudioStream> { it.format?.suffix == "m4a" }.thenByDescending { it.averageBitrate }).firstOrNull()
        if (h == 0 && audio != null) return psf.createMediaSource(item(Uri.parse(audio.content)))
        val vo = info.videoOnlyStreams.filter { it.isUrl && it.height == h }.sortedByDescending { it.codec?.startsWith("avc") == true }.firstOrNull()
        if (vo != null && audio != null) return MergingMediaSource(psf.createMediaSource(item(Uri.parse(vo.content))), psf.createMediaSource(item(Uri.parse(audio.content))))
        val muxed = info.videoStreams.filter { it.isUrl }.minByOrNull { Math.abs(it.height - h) }
        if (muxed != null) return psf.createMediaSource(item(Uri.parse(muxed.content)))
        if (audio != null) return psf.createMediaSource(item(Uri.parse(audio.content)))
        throw IllegalStateException("No playable streams found.")
    }

    fun next() {
        if (sleepEnd) { sleepEnd = false; exo.pause(); Ui.toast = "Sleep timer: stopped"; return }
        val q = Store.popQueue()
        if (q != null) { open(q, expanded); return }
        related.firstOrNull { it.id != cur?.id && Store.history.none { h -> h.id == it.id } }?.let { open(it, expanded) }
    }

    fun close() { job?.cancel(); sponsorJob?.cancel(); exo.stop(); exo.clearMediaItems(); cur = null; watch = null; expanded = false; playing = false }

    private fun startSponsor(id: String) {
        sponsorJob = main.launch {
            val segs = if (Store.sponsor.value) Yt.sponsorSegments(id) else emptyList()
            while (isActive) {
                delay(400)
                if (sleepAt in 1..System.currentTimeMillis()) { sleepAt = 0; exo.pause(); Ui.toast = "Sleep timer: stopped" }
                if (!exo.isPlaying || segs.isEmpty()) continue
                val t = exo.currentPosition / 1000.0
                segs.firstOrNull { t >= it.first && t < it.second - 0.5 }?.let { exo.seekTo((it.second * 1000).toLong()); Ui.toast = "Skipped sponsor segment" }
            }
        }
    }
}
