package app.ytlite.mobile

import android.app.Activity
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.res.Configuration
import androidx.activity.compose.BackHandler
import androidx.compose.animation.*
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import kotlinx.coroutines.launch
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.media3.ui.PlayerView
import coil.compose.AsyncImage

var inPip by mutableStateOf(false)

/** Full-screen watch page: video on top, details and related videos below. Landscape = just the video. */
@Composable
fun WatchPage(onChannel: (String) -> Unit) {
    val v = Player.cur ?: return
    val ctx = LocalContext.current; val act = ctx as Activity
    val land = LocalConfiguration.current.orientation == Configuration.ORIENTATION_LANDSCAPE
    BackHandler { if (land) act.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT else Player.expanded = false }
    DisposableEffect(land) {
        val c = WindowCompat.getInsetsController(act.window, act.window.decorView)
        if (land) { c.hide(WindowInsetsCompat.Type.systemBars()); c.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE } else c.show(WindowInsetsCompat.Type.systemBars())
        onDispose { c.show(WindowInsetsCompat.Type.systemBars()) }
    }
    Column(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)) {
        Box(Modifier.fillMaxWidth().then(if (land || inPip) Modifier.weight(1f) else Modifier.statusBarsPadding().aspectRatio(16f / 9f)).background(androidx.compose.ui.graphics.Color.Black)) {
            VideoSurface(Modifier.fillMaxSize())
            if (Player.audioOnly && Player.error == null) AsyncImage(v.thumb, null, Modifier.fillMaxSize(), contentScale = androidx.compose.ui.layout.ContentScale.Crop, alpha = 0.35f)
            if (Player.loading || (Player.watch == null && Player.error == null)) CircularProgressIndicator(Modifier.align(Alignment.Center))
            Player.error?.let { e -> Column(Modifier.align(Alignment.Center).clickable { Player.retry() }.padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally) { Icon(Icons.Default.Refresh, null, tint = androidx.compose.ui.graphics.Color.White); Text(e, color = androidx.compose.ui.graphics.Color.White, fontSize = 13.sp) } }
            if (!land && !inPip) IconButton({ Player.expanded = false }, Modifier.align(Alignment.TopStart)) { Icon(Icons.Default.KeyboardArrowDown, "Minimise", tint = androidx.compose.ui.graphics.Color.White) }
        }
        if (!land && !inPip) Details(v, onChannel)
    }
}

@Composable
fun VideoSurface(modifier: Modifier) {
    val act = LocalContext.current as Activity
    AndroidView(modifier = modifier, factory = { c ->
        PlayerView(c).apply {
            player = Player.exo; useController = true; controllerShowTimeoutMs = 3000
            setShowNextButton(false); setShowPreviousButton(false)
            setFullscreenButtonClickListener { fs -> act.requestedOrientation = if (fs) ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE else ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED }
        }
    }, update = { it.player = Player.exo })
}

@Composable
private fun Details(v: Vid, onChannel: (String) -> Unit) {
    val w = Player.watch; val ctx = LocalContext.current
    var more by remember(v.id) { mutableStateOf(false) }
    var qMenu by remember { mutableStateOf(false) }
    var sleepMenu by remember { mutableStateOf(false) }
    val c = Chan(w?.vid?.chUrl ?: v.chUrl, w?.vid?.channel ?: v.channel)
    val avatar = w?.info?.uploaderAvatars?.firstOrNull()?.url ?: Store.avatarFor(c.url)
    LaunchedEffect(c.url, avatar) { Store.cacheAvatar(c.url, avatar) }
    val dim = MaterialTheme.colorScheme.onSurfaceVariant
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 24.dp)) {
        item {
            Column(Modifier.padding(horizontal = 14.dp, vertical = 14.dp)) {
                Text(v.title, fontSize = 18.sp, fontWeight = FontWeight.Bold, lineHeight = 24.sp, letterSpacing = (-0.2).sp)
                Text(listOfNotNull(if (v.views >= 0) "${fmtCount(v.views)} views" else null, w?.info?.uploadDate?.offsetDateTime()?.toEpochSecond()?.let { ago(it) }).joinToString(" · "), Modifier.padding(top = 4.dp), color = dim, fontSize = 13.sp)
                Row(Modifier.fillMaxWidth().padding(top = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                    Row(Modifier.weight(1f).clickable(enabled = c.url.isNotEmpty()) { Player.expanded = false; onChannel(c.url) }, verticalAlignment = Alignment.CenterVertically) {
                        Avatar(avatar, c.name, 40)
                        Text(c.name, Modifier.padding(start = 10.dp, end = 8.dp), fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    val f = Store.isFollowing(c.url)
                    if (c.url.isNotEmpty()) Pill(if (f) Icons.Default.NotificationsActive else Icons.Default.NotificationsNone, if (f) "Following" else "Follow", active = f, filled = !f) { Store.follow(c.copy(avatar = avatar)) }
                }
                Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(top = 14.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Box {
                        Pill(Icons.Default.Tune, if (Player.height == 0 && Player.audioOnly) "Audio only" else if (Player.height == 0) "Live" else "${Player.height}p") { qMenu = true }
                        DropdownMenu(qMenu, { qMenu = false }, shape = RoundedCornerShape(14.dp), containerColor = MaterialTheme.colorScheme.surfaceContainerHigh) {
                            Player.heights.reversed().forEach { h -> DropdownMenuItem({ Text("${h}p" + if (h == Player.height) "  ✓" else "") }, { Player.setQuality(h); qMenu = false }) }
                            DropdownMenuItem({ Text("Audio only" + if (Player.height == 0 && Player.audioOnly) "  ✓" else "") }, { Player.setQuality(0); qMenu = false })
                        }
                    }
                    Pill(Icons.Default.Headphones, "Audio mode", active = Player.audioOnly) { Player.toggleAudio() }
                    Pill(Icons.Default.AddToQueue, "Queue") { Store.enqueue(v); Ui.toast = "Added to queue" }
                    if (Auth.signedIn) {
                        var liked by remember(v.id) { mutableStateOf(false) }
                        Pill(Icons.Default.ThumbUp, if (liked) "Liked" else "Like", active = liked) { liked = !liked; val on = liked; App.scope.launch { runCatching { Tube.like(v.id, on) }.onFailure { Ui.toast = "Couldn’t update your like" } } }
                        Pill(Icons.Default.WatchLater, "Watch later") { App.scope.launch { runCatching { Tube.watchLater(v.id) }.onSuccess { Ui.toast = "Saved to Watch later" }.onFailure { Ui.toast = "Couldn’t save to Watch later" } } }
                    }
                    val saved = Store.downloads.any { it.id == v.id }; val p = Dl.progress[v.id]
                    Pill(if (saved) Icons.Default.DownloadDone else Icons.Default.Download, if (saved) "Saved" else if (p != null) "${(p * 100).toInt()}%" else "Download", active = saved) { if (!saved && p == null) Dl.start(v, Player.audioOnly) }
                    Box {
                        Pill(Icons.Default.Bedtime, if (Player.sleepAt > 0 || Player.sleepEnd) "Sleep on" else "Sleep", active = Player.sleepAt > 0 || Player.sleepEnd) { sleepMenu = true }
                        DropdownMenu(sleepMenu, { sleepMenu = false }, shape = RoundedCornerShape(14.dp), containerColor = MaterialTheme.colorScheme.surfaceContainerHigh) {
                            listOf(15, 30, 45, 60).forEach { m -> DropdownMenuItem({ Text("$m minutes") }, { Player.sleepEnd = false; Player.sleepAt = System.currentTimeMillis() + m * 60_000L; sleepMenu = false; Ui.toast = "Sleep timer: $m min" }) }
                            DropdownMenuItem({ Text("End of video") }, { Player.sleepAt = 0; Player.sleepEnd = true; sleepMenu = false; Ui.toast = "Will stop after this video" })
                            DropdownMenuItem({ Text("Off") }, { Player.sleepAt = 0; Player.sleepEnd = false; sleepMenu = false })
                        }
                    }
                    Pill(Icons.Default.Share, "Share") { ctx.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, "https://youtu.be/${v.id}"), null)) }
                }
                val desc = w?.info?.description?.content ?: ""
                if (desc.isNotBlank()) Surface(Modifier.padding(top = 14.dp).fillMaxWidth().clickable { more = !more }, shape = RoundedCornerShape(14.dp), color = MaterialTheme.colorScheme.surfaceVariant) {
                    Text(androidx.core.text.HtmlCompat.fromHtml(desc, androidx.core.text.HtmlCompat.FROM_HTML_MODE_COMPACT).toString().trim(), Modifier.padding(12.dp), fontSize = 13.sp, lineHeight = 19.sp, maxLines = if (more) 400 else 3, overflow = TextOverflow.Ellipsis)
                }
            }
        }
        if (Store.queue.isNotEmpty()) item { Text("Up next · ${Store.queue.size} in queue", Modifier.padding(horizontal = 14.dp, vertical = 6.dp), fontWeight = FontWeight.Bold, fontSize = 16.sp) }
        items(Store.queue.toList(), key = { "q" + it.id }) { VideoCard(it, onChannel = onChannel) }
        item { Text("Related", Modifier.padding(14.dp, 10.dp, 14.dp, 10.dp), fontWeight = FontWeight.Bold, fontSize = 16.sp) }
        items(Player.related, key = { it.id }) { VideoCard(it, onChannel = { u -> Player.expanded = false; onChannel(u) }) }
    }
}

/** Small bar above the navigation while a video is open but collapsed. */
@Composable
fun MiniPlayer(modifier: Modifier = Modifier) {
    val v = Player.cur ?: return
    Surface(modifier.fillMaxWidth().padding(horizontal = 8.dp).clip(RoundedCornerShape(16.dp)).clickable { Player.expanded = true }, shape = RoundedCornerShape(16.dp), color = MaterialTheme.colorScheme.surfaceContainerHigh, shadowElevation = 10.dp, border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)) {
        Column {
            Row(Modifier.height(60.dp), verticalAlignment = Alignment.CenterVertically) {
                AsyncImage(v.thumb, null, Modifier.width(106.dp).fillMaxHeight(), contentScale = androidx.compose.ui.layout.ContentScale.Crop)
                Column(Modifier.weight(1f).padding(horizontal = 10.dp)) {
                    Text(v.title, maxLines = 1, overflow = TextOverflow.Ellipsis, fontSize = 14.sp, fontWeight = FontWeight.Medium)
                    Text(v.channel, maxLines = 1, overflow = TextOverflow.Ellipsis, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                IconButton({ if (Player.exo.isPlaying) Player.exo.pause() else Player.exo.play() }) { Icon(if (Player.playing) Icons.Default.Pause else Icons.Default.PlayArrow, "Play/pause") }
                IconButton({ Player.close() }) { Icon(Icons.Default.Close, "Close") }
            }
            var frac by remember { mutableStateOf(0f) }
            LaunchedEffect(v.id) { while (true) { kotlinx.coroutines.delay(500); val d = Player.exo.duration; frac = if (d > 0) (Player.exo.currentPosition.toFloat() / d).coerceIn(0f, 1f) else 0f } }
            LinearProgressIndicator(progress = { frac }, Modifier.fillMaxWidth().height(2.dp))
        }
    }
}
