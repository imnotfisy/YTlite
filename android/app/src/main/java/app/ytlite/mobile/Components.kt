package app.ytlite.mobile

import androidx.compose.animation.core.*
import androidx.compose.foundation.*
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.ui.composed
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.geometry.*
import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import org.schabi.newpipe.extractor.Page

fun fmtDur(s: Long): String { if (s <= 0) return "LIVE"; val h = s / 3600; val m = s % 3600 / 60; val x = s % 60; return if (h > 0) "%d:%02d:%02d".format(h, m, x) else "%d:%02d".format(m, x) }
fun fmtCount(n: Long): String = when { n < 0 -> ""; n >= 1_000_000_000 -> "%.1fB".format(n / 1e9); n >= 1_000_000 -> "%.1fM".format(n / 1e6); n >= 1_000 -> "%.1fK".format(n / 1e3); else -> "$n" }
fun fmtBytes(b: Long): String = when { b >= 1L shl 30 -> "%.1f GB".format(b / 1073741824.0); b >= 1L shl 20 -> "%.0f MB".format(b / 1048576.0); else -> "${b / 1024} KB" }
fun ago(ts: Long): String { if (ts <= 0) return ""; val d = System.currentTimeMillis() / 1000 - ts; return when { d < 3600 -> "${(d / 60).coerceAtLeast(1)} min ago"; d < 86400 -> "${d / 3600} h ago"; d < 86400 * 30 -> "${d / 86400} d ago"; d < 86400 * 365 -> "${d / 86400 / 30} mo ago"; else -> "${d / 86400 / 365} y ago" } }


// ---------------------------------------------------------------- brand
@Composable
fun Logo(size: Dp = 28.dp) {
    Canvas(Modifier.size(size)) {
        val s = this.size.width / 32f
        drawRoundRect(Violet, Offset(1f * s, 6f * s), Size(30f * s, 20f * s), CornerRadius(6.5f * s, 6.5f * s))
        drawPath(Path().apply { moveTo(13f * s, 11.5f * s); lineTo(13f * s, 20.5f * s); lineTo(21f * s, 16f * s); close() }, Color.White)
    }
}

@Composable
fun Wordmark(size: TextUnit = 19.sp) {
    val dim = MaterialTheme.colorScheme.onSurfaceVariant
    Text(buildAnnotatedString { withStyle(SpanStyle(fontWeight = FontWeight.Bold)) { append("YT") }; withStyle(SpanStyle(fontWeight = FontWeight.Normal, color = dim)) { append("lite") } }, fontSize = size, letterSpacing = (-0.2).sp)
}

// ---------------------------------------------------------------- motion helpers
fun Modifier.shimmer(): Modifier = composed {
    val t = rememberInfiniteTransition(label = "sh")
    val x by t.animateFloat(-1f, 2f, infiniteRepeatable(tween(1300, easing = LinearEasing)), label = "x")
    val base = MaterialTheme.colorScheme.surfaceVariant
    val hi = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.07f).compositeOver(base)
    drawWithCache { val w = size.width; onDrawBehind { drawRect(Brush.horizontalGradient(listOf(base, hi, base), startX = x * w, endX = x * w + w * 0.8f)) } }
}

/** Click with a small press-down scale, like the desktop cards. Apply before background/clip so the whole thing scales. */
fun Modifier.tappable(onClick: () -> Unit): Modifier = composed {
    var pressed by remember { mutableStateOf(false) }
    val sc by animateFloatAsState(if (pressed) 0.97f else 1f, spring(stiffness = 700f), label = "ps")
    graphicsLayer { scaleX = sc; scaleY = sc }.pointerInput(Unit) { detectTapGestures(onPress = { pressed = true; tryAwaitRelease(); pressed = false }, onTap = { onClick() }) }
}

@Composable
fun SkeletonCard() {
    Column(Modifier.fillMaxWidth().padding(horizontal = 12.dp).padding(bottom = 18.dp)) {
        Box(Modifier.fillMaxWidth().aspectRatio(16f / 9f).clip(RoundedCornerShape(14.dp)).shimmer())
        Row(Modifier.padding(top = 10.dp), verticalAlignment = Alignment.Top) {
            Box(Modifier.size(36.dp).clip(CircleShape).shimmer())
            Column(Modifier.padding(start = 10.dp).weight(1f)) {
                Box(Modifier.fillMaxWidth(0.9f).height(14.dp).clip(RoundedCornerShape(5.dp)).shimmer())
                Box(Modifier.padding(top = 8.dp).fillMaxWidth(0.5f).height(12.dp).clip(RoundedCornerShape(5.dp)).shimmer())
            }
        }
    }
}

// ---------------------------------------------------------------- video card
/** One video, in the desktop style: rounded thumbnail, channel picture, title, channel and meta, overflow menu. */
@Composable
fun VideoCard(v: Vid, isNew: Boolean = false, onChannel: ((String) -> Unit)? = null, onRemove: (() -> Unit)? = null) {
    var menu by remember { mutableStateOf(false) }
    val dl = Dl.progress[v.id]
    val saved = Store.downloads.any { it.id == v.id }
    var appear by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { appear = true }
    val a by animateFloatAsState(if (appear) 1f else 0f, tween(380, easing = FastOutSlowInEasing), label = "in")
    val acc = MaterialTheme.colorScheme.primary
    Column(Modifier.graphicsLayer { alpha = a; translationY = (1f - a) * 28f }.fillMaxWidth().tappable { Player.open(v) }.padding(horizontal = 12.dp).padding(bottom = 18.dp)) {
        Box(Modifier.clip(RoundedCornerShape(14.dp))) {
            AsyncImage(v.thumb, null, Modifier.fillMaxWidth().aspectRatio(16f / 9f).background(MaterialTheme.colorScheme.surfaceVariant), contentScale = ContentScale.Crop)
            val live = v.dur <= 0
            Text(fmtDur(v.dur), Modifier.align(Alignment.BottomEnd).padding(8.dp).background(if (live) acc else Color(0xC7000000), RoundedCornerShape(6.dp)).padding(horizontal = 6.dp, vertical = 2.dp), color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
            if (isNew) Text("NEW", Modifier.align(Alignment.TopStart).padding(8.dp).background(acc, RoundedCornerShape(6.dp)).padding(horizontal = 7.dp, vertical = 2.dp), color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Bold)
            if (dl != null) LinearProgressIndicator(progress = { dl }, Modifier.align(Alignment.BottomStart).fillMaxWidth().height(3.dp), color = acc, trackColor = Color(0x66000000))
        }
        Row(Modifier.padding(top = 10.dp), verticalAlignment = Alignment.Top) {
            Avatar(Store.avatarFor(v.chUrl), v.channel, 36)
            Column(Modifier.weight(1f).padding(start = 10.dp)) {
                Text(v.title, maxLines = 2, overflow = TextOverflow.Ellipsis, fontWeight = FontWeight.SemiBold, fontSize = 15.sp, lineHeight = 20.sp, letterSpacing = (-0.1).sp)
                val meta = listOfNotNull(if (v.views >= 0) "${fmtCount(v.views)} views" else null, ago(v.ts).ifEmpty { null }).joinToString(" · ")
                Text(v.channel, Modifier.padding(top = 2.dp), color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (meta.isNotEmpty() || saved) Text(meta + (if (saved) (if (meta.isEmpty()) "" else " · ") + "saved offline" else ""), color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 12.5.sp, maxLines = 1)
            }
            Box {
                IconButton({ menu = true }, Modifier.size(36.dp)) { Icon(Icons.Default.MoreVert, "More", tint = MaterialTheme.colorScheme.onSurfaceVariant) }
                DropdownMenu(menu, { menu = false }, shape = RoundedCornerShape(14.dp), containerColor = MaterialTheme.colorScheme.surfaceContainerHigh) {
                    DropdownMenuItem({ Text("Play next") }, { Store.playNext(v); menu = false; Ui.toast = "Playing next" }, leadingIcon = { Icon(Icons.Default.PlaylistPlay, null) })
                    DropdownMenuItem({ Text("Add to queue") }, { Store.enqueue(v); menu = false; Ui.toast = "Added to queue" }, leadingIcon = { Icon(Icons.Default.AddToQueue, null) })
                    if (!saved) {
                        DropdownMenuItem({ Text("Download video") }, { Dl.start(v, false); menu = false }, leadingIcon = { Icon(Icons.Default.Download, null) })
                        DropdownMenuItem({ Text("Download audio") }, { Dl.start(v, true); menu = false }, leadingIcon = { Icon(Icons.Default.Audiotrack, null) })
                    }
                    if (onChannel != null && v.chUrl.isNotEmpty()) DropdownMenuItem({ Text("Go to channel") }, { onChannel(v.chUrl); menu = false }, leadingIcon = { Icon(Icons.Default.AccountCircle, null) })
                    if (onRemove != null) DropdownMenuItem({ Text("Remove") }, { onRemove(); menu = false }, leadingIcon = { Icon(Icons.Default.Delete, null) })
                }
            }
        }
    }
}

/** A list that keeps loading more as you scroll. [first] gives page one, [more] the following pages; [fallback] (optional) keeps it endless. */
class Feed(
    private val first: suspend () -> PageOf<Vid>,
    private val more: (suspend (Page) -> PageOf<Vid>)? = null,
    private val fallback: List<String> = emptyList(),
) {
    val items = mutableStateListOf<Vid>()
    var loading by mutableStateOf(false); private set
    var error by mutableStateOf<String?>(null); private set
    var done by mutableStateOf(false); private set
    private var next: Page? = null; private var started = false; private var fi = -1; private var fnext: Page? = null; private var inFallback = false

    suspend fun load() {
        if (loading || done) return
        loading = true; error = null
        try {
            val p: PageOf<Vid>
            if (!started) { started = true; p = first(); next = p.next; if (next == null) inFallback = fallback.isNotEmpty() }
            else if (!inFallback && next != null && more != null) { p = more.invoke(next!!); next = p.next; if (next == null) inFallback = fallback.isNotEmpty() }
            else if (inFallback || fallback.isNotEmpty()) {
                if (fnext == null) fi++
                if (fi >= fallback.size * 3) { done = true; loading = false; return }
                p = Yt.search(fallback[fi % fallback.size], fnext); fnext = p.next
            } else { done = true; loading = false; return }
            val seen = items.mapTo(HashSet()) { it.id }
            val fresh = p.items.filter { seen.add(it.id) }
            items.addAll(fresh); Store.wantAvatars(fresh)
            if (p.items.isEmpty() && next == null && !inFallback) done = true
        } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { error = e.message?.take(100) ?: "Network problem" }
        loading = false
    }
}

@Composable
fun FeedList(feed: Feed, modifier: Modifier = Modifier, state: LazyListState = rememberLazyListState(), header: (@Composable () -> Unit)? = null, isNew: (Vid) -> Boolean = { false }, onChannel: ((String) -> Unit)? = null, empty: String = "Nothing here yet.") {
    LaunchedEffect(feed) { feed.load() }
    val nearEnd by remember { derivedStateOf { val l = state.layoutInfo; l.totalItemsCount > 0 && (l.visibleItemsInfo.lastOrNull()?.index ?: 0) >= l.totalItemsCount - 4 } }
    LaunchedEffect(nearEnd, feed.items.size) { if (nearEnd || feed.items.isEmpty()) feed.load() }
    LazyColumn(modifier.fillMaxSize(), state = state, contentPadding = PaddingValues(bottom = 170.dp)) {
        if (header != null) item { header() }
        if (feed.items.isEmpty() && (feed.loading || (!feed.done && feed.error == null))) items(3) { SkeletonCard() }
        itemsIndexed(feed.items, key = { _, v -> v.id }) { _, v -> VideoCard(v, isNew(v), onChannel) }
        item {
            Box(Modifier.fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) {
                val scope = rememberCoroutineScope()
                when {
                    feed.loading && feed.items.isNotEmpty() -> CircularProgressIndicator(Modifier.size(28.dp), strokeWidth = 3.dp)
                    feed.error != null -> Column(horizontalAlignment = Alignment.CenterHorizontally) { Text(feed.error!!, color = MaterialTheme.colorScheme.onSurfaceVariant); TextButton({ scope.launch { feed.load() } }) { Text("Retry") } }
                    feed.items.isEmpty() && feed.done -> Text(empty, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
    }
}

@Composable
fun Avatar(url: String, name: String, size: Int = 40) {
    if (url.isNotEmpty()) AsyncImage(url, null, Modifier.size(size.dp).clip(CircleShape).background(MaterialTheme.colorScheme.surfaceVariant), contentScale = ContentScale.Crop)
    else {
        val hue = ((name.hashCode() % 360) + 360) % 360
        Box(Modifier.size(size.dp).clip(CircleShape).background(Color.hsv(hue.toFloat(), 0.42f, 0.52f)), contentAlignment = Alignment.Center) { Text(name.take(1).uppercase(), color = Color.White, fontWeight = FontWeight.SemiBold, fontSize = (size * 0.4f).sp) }
    }
}

/** Page header: bold title with an optional dim count next to it, like the desktop page titles. */
@Composable
fun TopBar(title: String, onBack: (() -> Unit)? = null, sub: String? = null, actions: @Composable RowScope.() -> Unit = {}) {
    Row(Modifier.fillMaxWidth().statusBarsPadding().height(60.dp).padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        if (onBack != null) IconButton(onBack) { Icon(Icons.Default.ArrowBack, "Back") } else Spacer(Modifier.width(14.dp))
        Text(title, fontSize = 22.sp, fontWeight = FontWeight.Bold, letterSpacing = (-0.4).sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = sub == null))
        if (sub != null) Text(sub, Modifier.weight(1f).padding(start = 10.dp), color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 13.sp, maxLines = 1)
        actions()
    }
}

/** Home header: logo, wordmark and a search field, as in the desktop title bar. */
@Composable
fun HomeBar(onSearch: () -> Unit) {
    Row(Modifier.fillMaxWidth().statusBarsPadding().height(64.dp).padding(horizontal = 14.dp), verticalAlignment = Alignment.CenterVertically) {
        Logo(30.dp); Spacer(Modifier.width(8.dp)); Wordmark(19.sp); Spacer(Modifier.width(12.dp))
        Row(Modifier.weight(1f).height(40.dp).clip(RoundedCornerShape(10.dp)).background(MaterialTheme.colorScheme.surfaceContainer).border(1.dp, MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(10.dp)).clickable { onSearch() }.padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Default.Search, null, Modifier.size(18.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
            Text("Search", Modifier.padding(start = 8.dp), color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 14.5.sp)
        }
    }
}

@Composable
fun Empty(icon: ImageVector, title: String, text: String) {
    Column(Modifier.fillMaxSize().padding(40.dp), Arrangement.Center, Alignment.CenterHorizontally) {
        Box(Modifier.size(76.dp).clip(CircleShape).background(MaterialTheme.colorScheme.primary.copy(alpha = 0.12f)), contentAlignment = Alignment.Center) { Icon(icon, null, Modifier.size(34.dp), tint = MaterialTheme.colorScheme.primary) }
        Text(title, Modifier.padding(top = 18.dp), fontSize = 19.sp, fontWeight = FontWeight.Bold, letterSpacing = (-0.2).sp)
        Text(text, Modifier.padding(top = 6.dp), color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = androidx.compose.ui.text.style.TextAlign.Center, lineHeight = 21.sp)
    }
}

/** Rounded pill button used for the actions under a video. */
@Composable
fun Pill(icon: ImageVector?, text: String, active: Boolean = false, filled: Boolean = false, onClick: () -> Unit) {
    val acc = MaterialTheme.colorScheme.primary
    val fg = if (filled) Color.White else if (active) acc else MaterialTheme.colorScheme.onSurface
    val bg = if (filled) acc else if (active) acc.copy(alpha = 0.16f) else MaterialTheme.colorScheme.surfaceVariant
    Row(Modifier.tappable(onClick).height(36.dp).clip(RoundedCornerShape(18.dp)).background(bg).padding(horizontal = 14.dp), verticalAlignment = Alignment.CenterVertically) {
        if (icon != null) { Icon(icon, null, Modifier.size(18.dp), tint = fg); Spacer(Modifier.width(7.dp)) }
        Text(text, fontSize = 14.sp, fontWeight = FontWeight.Medium, color = fg, maxLines = 1)
    }
}

/** Segmented control, like the desktop settings. */
@Composable
fun Segmented(options: List<String>, selected: Int, onSelect: (Int) -> Unit) {
    Row(Modifier.padding(horizontal = 16.dp).fillMaxWidth().clip(RoundedCornerShape(11.dp)).background(MaterialTheme.colorScheme.surfaceVariant).padding(3.dp)) {
        options.forEachIndexed { i, o ->
            Box(Modifier.weight(1f).height(34.dp).clip(RoundedCornerShape(8.dp)).background(if (i == selected) MaterialTheme.colorScheme.background else Color.Transparent).clickable { onSelect(i) }, contentAlignment = Alignment.Center) {
                Text(o, fontSize = 13.5.sp, fontWeight = if (i == selected) FontWeight.SemiBold else FontWeight.Normal, color = if (i == selected) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}
