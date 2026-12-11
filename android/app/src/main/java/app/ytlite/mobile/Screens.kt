package app.ytlite.mobile

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject

private val TOPICS = listOf("trending videos", "popular today", "new releases this week", "best videos of the month", "documentary", "live performance", "tutorial", "podcast highlights")

fun newHomeFeed(): Feed {
    if (Auth.signedIn) return Feed({ Tube.page(Tube.browse("FEwhat_to_watch")) }, { p -> Tube.page(Tube.more(p.url!!)) }, fallback = listOf("trending videos") + TOPICS)
    val queries = Store.history.map { it.channel }.filter { it.isNotBlank() }.distinct().take(6) + TOPICS
    return Feed({ Yt.trending() }, { Yt.search("trending", it) }, fallback = queries)
}

@Composable
fun HomeScreen(feed: Feed, state: androidx.compose.foundation.lazy.LazyListState, onChannel: (String) -> Unit, onSearch: () -> Unit) {
    Column(Modifier.fillMaxSize()) {
        HomeBar(onSearch)
        FeedList(feed, state = state, onChannel = onChannel)
    }
}

@Composable
fun FollowingScreen(onChannel: (String) -> Unit) {
    if (Auth.signedIn) { SubscriptionsScreen(onChannel); return }
    val snapshot = remember { Store.seen }
    val baseline = remember { snapshot.isEmpty() }
    var feed by remember { mutableStateOf<Feed?>(null) }
    var refresh by remember { mutableStateOf(0) }
    LaunchedEffect(Store.following.size, refresh) {
        if (Store.following.isEmpty()) { feed = null; return@LaunchedEffect }
        feed = Feed({
            val all = coroutineScope { Store.following.toList().chunked(4).flatMap { grp -> grp.map { async { Yt.latest(it.url) } }.awaitAll() }.flatten() }
            val sorted = all.sortedByDescending { it.ts }
            Store.markSeen(sorted.map { it.id }); PageOf(sorted, null)
        })
    }
    Column(Modifier.fillMaxSize()) {
        TopBar("Following", sub = if (Store.following.isEmpty()) null else "${Store.following.size} channel${if (Store.following.size == 1) "" else "s"}", actions = { IconButton({ refresh++ }) { Icon(Icons.Default.Refresh, "Refresh") } })
        if (Store.following.isEmpty()) Empty(Icons.Default.NotificationsNone, "Nothing followed yet", "Open any video and tap Follow. New uploads from those channels show up here, no account needed.")
        else feed?.let { f ->
            FeedList(f, isNew = { !baseline && it.id !in snapshot }, onChannel = onChannel, empty = "No recent videos.", header = {
                LazyRow(contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                    items(Store.following.toList(), key = { it.url }) { c ->
                        Column(Modifier.width(68.dp).clickable { onChannel(c.url) }, horizontalAlignment = Alignment.CenterHorizontally) {
                            Avatar(c.avatar, c.name, 56); Text(c.name, fontSize = 11.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 4.dp))
                        }
                    }
                }
            })
        }
    }
}

@Composable
fun SubscriptionsScreen(onChannel: (String) -> Unit) {
    var refresh by remember { mutableStateOf(0) }
    val feed = remember(refresh) { Feed({ Tube.page(Tube.browse("FEsubscriptions")) }, { p -> Tube.page(Tube.more(p.url!!)) }) }
    var chans by remember { mutableStateOf<List<Chan>>(emptyList()) }
    LaunchedEffect(refresh) { chans = runCatching { Tube.browse("FEchannels").channels }.getOrDefault(emptyList()) }
    Column(Modifier.fillMaxSize()) {
        TopBar("Subscriptions", sub = if (chans.isEmpty()) null else "${chans.size} channels", actions = { IconButton({ refresh++ }) { Icon(Icons.Default.Refresh, "Refresh") } })
        FeedList(feed, onChannel = onChannel, empty = "No new videos from your subscriptions.", header = {
            if (chans.isNotEmpty()) LazyRow(contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                items(chans, key = { it.url }) { c ->
                    Column(Modifier.width(68.dp).clickable { onChannel(c.url) }, horizontalAlignment = Alignment.CenterHorizontally) {
                        Avatar(c.avatar, c.name, 56); Text(c.name, fontSize = 11.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 4.dp))
                    }
                }
            }
        })
    }
}

@Composable
fun LibraryScreen(go: (Dest) -> Unit) {
    Column(Modifier.fillMaxSize()) {
        TopBar("Library")
        @Composable fun row(icon: androidx.compose.ui.graphics.vector.ImageVector, t: String, sub: String, d: Dest) =
            ListItem({ Text(t, fontWeight = FontWeight.Medium) }, Modifier.clickable { go(d) }, supportingContent = { Text(sub) }, leadingContent = { Box(Modifier.size(44.dp).clip(androidx.compose.foundation.shape.RoundedCornerShape(13.dp)).background(MaterialTheme.colorScheme.primary.copy(alpha = 0.12f)), contentAlignment = Alignment.Center) { Icon(icon, null, tint = MaterialTheme.colorScheme.primary) } }, colors = ListItemDefaults.colors(containerColor = androidx.compose.ui.graphics.Color.Transparent))
        if (Auth.signedIn) {
            row(Icons.Default.WatchLater, "Watch later", "From your YouTube account", Dest.YtList("Watch later", "VLWL"))
            row(Icons.Default.ThumbUp, "Liked videos", "From your YouTube account", Dest.YtList("Liked videos", "VLLL"))
            row(Icons.Default.Restore, "YouTube history", "Everything you watched, synced", Dest.YtList("YouTube history", "FEhistory"))
            row(Icons.Default.VideoLibrary, "Playlists", "Your YouTube playlists", Dest.Playlists)
        }
        row(Icons.Default.History, if (Auth.signedIn) "On this phone" else "History", "${Store.history.size} videos", Dest.History)
        row(Icons.Default.Download, "Downloads", "${Store.downloads.size} videos · ${fmtBytes(Store.diskBytes())} used · ${fmtBytes(Store.freeBytes())} free", Dest.Downloads)
        row(Icons.Default.QueueMusic, "Queue", "${Store.queue.size} up next", Dest.Queue)
        row(Icons.Default.Settings, "Settings", "Quality, audio mode, SponsorBlock, updates", Dest.Settings)
        if (Store.history.isNotEmpty()) {
            Text("Recently watched", Modifier.padding(16.dp, 14.dp, 16.dp, 6.dp), fontWeight = FontWeight.SemiBold)
            LazyRow(contentPadding = PaddingValues(horizontal = 12.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                items(Store.history.take(12), key = { it.id }) { v ->
                    Column(Modifier.width(160.dp).clickable { Player.open(v) }) {
                        coil.compose.AsyncImage(v.thumb, null, Modifier.fillMaxWidth().aspectRatio(16f / 9f).clip(androidx.compose.foundation.shape.RoundedCornerShape(10.dp)), contentScale = androidx.compose.ui.layout.ContentScale.Crop)
                        Text(v.title, maxLines = 2, overflow = TextOverflow.Ellipsis, fontSize = 12.sp, modifier = Modifier.padding(top = 4.dp))
                    }
                }
            }
        }
    }
}

@Composable
fun SearchScreen(onBack: () -> Unit, onChannel: (String) -> Unit) {
    var text by remember { mutableStateOf("") }
    var query by remember { mutableStateOf<String?>(null) }
    var sugg by remember { mutableStateOf<List<String>>(emptyList()) }
    val focus = remember { FocusRequester() }
    val feed = remember(query) { query?.let { q -> Feed({ Yt.search(q) }, { Yt.search(q, it) }) } }
    LaunchedEffect(Unit) { focus.requestFocus() }
    LaunchedEffect(text) { if (text.length < 2) sugg = emptyList() else { delay(200); sugg = Yt.suggest(text).take(8) } }
    val fm = androidx.compose.ui.platform.LocalFocusManager.current
    fun go(q: String) { if (q.isBlank()) return; fm.clearFocus(); text = q; query = q; sugg = emptyList(); Store.searched(q) }
    Column(Modifier.fillMaxSize()) {
        Row(Modifier.statusBarsPadding().height(60.dp).padding(end = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onBack) { Icon(Icons.Default.ArrowBack, "Back") }
            OutlinedTextField(text, { text = it; if (query != null && it != query) query = null }, Modifier.weight(1f).focusRequester(focus), singleLine = true, placeholder = { Text("Search YouTube") },
                shape = androidx.compose.foundation.shape.RoundedCornerShape(28.dp), keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search), keyboardActions = KeyboardActions(onSearch = { go(text) }),
                trailingIcon = { if (text.isNotEmpty()) IconButton({ text = ""; query = null }) { Icon(Icons.Default.Close, "Clear") } })
        }
        if (query == null) {
            LazyColumn(Modifier.fillMaxSize()) {
                val list = if (text.length >= 2) sugg else Store.searches.toList()
                items(list) { s ->
                    ListItem({ Text(s) }, Modifier.clickable { go(s) }, leadingContent = { Icon(if (text.length >= 2) Icons.Default.Search else Icons.Default.History, null) },
                        trailingContent = { IconButton({ text = s }) { Icon(Icons.Default.NorthWest, "Use") } }, colors = ListItemDefaults.colors(containerColor = androidx.compose.ui.graphics.Color.Transparent))
                }
                if (text.length < 2 && Store.searches.isNotEmpty()) item { TextButton({ Store.clearSearches() }, Modifier.padding(8.dp)) { Text("Clear search history") } }
            }
        } else feed?.let { FeedList(it, onChannel = onChannel, empty = "No results.") }
    }
}

@Composable
fun ChannelScreen(url: String, onBack: () -> Unit, onChannel: (String) -> Unit) {
    var data by remember(url) { mutableStateOf<ChannelData?>(null) }
    var err by remember(url) { mutableStateOf<String?>(null) }
    LaunchedEffect(url) { try { data = Yt.channel(url).also { Store.cacheAvatar(url, it.chan.avatar) } } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { err = e.message?.take(100) ?: "Couldn't load channel" } }
    val d = data
    Column(Modifier.fillMaxSize()) {
        TopBar(d?.chan?.name ?: "Channel", onBack)
        when {
            err != null -> Empty(Icons.Default.ErrorOutline, "Couldn't load", err!!)
            d == null -> Box(Modifier.fillMaxSize(), Alignment.Center) { CircularProgressIndicator() }
            else -> {
                val feed = remember(d) { Feed({ d.videos }, { p -> Yt.channelMore(d.chan.url, p) }) }
                FeedList(feed, onChannel = onChannel, empty = "No videos.", header = {
                    Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                        Avatar(d.chan.avatar, d.chan.name, 64)
                        Column(Modifier.weight(1f).padding(horizontal = 14.dp)) {
                            Text(d.chan.name, fontSize = 18.sp, fontWeight = FontWeight.Bold, maxLines = 2)
                            if (d.subs >= 0) Text("${fmtCount(d.subs)} subscribers", color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 13.sp)
                        }
                        val f = Store.isFollowing(d.chan.url)
                        if (f) OutlinedButton({ Store.follow(d.chan) }) { Text("Following") } else Button({ Store.follow(d.chan) }) { Text("Follow") }
                    }
                })
            }
        }
    }
}

@Composable
fun HistoryScreen(onBack: () -> Unit, onChannel: (String) -> Unit) {
    Column(Modifier.fillMaxSize()) {
        TopBar("History", onBack, actions = { if (Store.history.isNotEmpty()) TextButton({ Store.clearHistory() }) { Text("Clear") } })
        if (Store.history.isEmpty()) Empty(Icons.Default.History, "No history", "Videos you watch show up here.")
        else LazyColumn(contentPadding = PaddingValues(bottom = 170.dp)) { items(Store.history.toList(), key = { it.id }) { VideoCard(it, onChannel = onChannel) } }
    }
}

@Composable
fun DownloadsScreen(onBack: () -> Unit, onChannel: (String) -> Unit) {
    Column(Modifier.fillMaxSize()) {
        TopBar("Downloads", onBack, sub = "${Store.downloads.size} videos")
        Text("${Store.downloads.size} videos · ${fmtBytes(Store.diskBytes())} used · ${fmtBytes(Store.freeBytes())} free", Modifier.padding(horizontal = 16.dp, vertical = 4.dp), color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 13.sp)
        val active = Dl.progress.keys.toList()
        if (Store.downloads.isEmpty() && active.isEmpty()) Empty(Icons.Default.Download, "No downloads", "Use ⋮ on any video to save it for offline. There's no limit except your free space.")
        else LazyColumn(contentPadding = PaddingValues(bottom = 170.dp)) {
            items(Store.downloads.toList(), key = { it.id }) { VideoCard(it, onChannel = onChannel, onRemove = { Store.removeDownload(it) }) }
        }
    }
}

@Composable
fun QueueScreen(onBack: () -> Unit) {
    Column(Modifier.fillMaxSize()) {
        TopBar("Queue", onBack, actions = { if (Store.queue.isNotEmpty()) TextButton({ Store.queue.toList().forEach { Store.dequeue(it) } }) { Text("Clear") } })
        if (Store.queue.isEmpty()) Empty(Icons.Default.QueueMusic, "Queue is empty", "Use ⋮ on a video and choose Add to queue.")
        else LazyColumn(contentPadding = PaddingValues(bottom = 170.dp)) {
            itemsIndexed(Store.queue.toList(), key = { _, v -> v.id }) { i, v ->
                ListItem({ Text(v.title, maxLines = 2, overflow = TextOverflow.Ellipsis) }, Modifier.clickable { Store.dequeue(v); Player.open(v) }, supportingContent = { Text(v.channel) },
                    leadingContent = { coil.compose.AsyncImage(v.thumb, null, Modifier.width(96.dp).aspectRatio(16f / 9f).clip(androidx.compose.foundation.shape.RoundedCornerShape(8.dp)), contentScale = androidx.compose.ui.layout.ContentScale.Crop) },
                    trailingContent = { Row { IconButton({ Store.moveQueue(i, i - 1) }, enabled = i > 0) { Icon(Icons.Default.KeyboardArrowUp, "Up") }; IconButton({ Store.moveQueue(i, i + 1) }, enabled = i < Store.queue.size - 1) { Icon(Icons.Default.KeyboardArrowDown, "Down") }; IconButton({ Store.dequeue(v) }) { Icon(Icons.Default.Close, "Remove") } } })
            }
        }
    }
}

@Composable
fun SettingsScreen(onBack: () -> Unit, go: (Dest) -> Unit = {}) {
    val ctx = LocalContext.current; val scope = rememberCoroutineScope()
    var upd by remember { mutableStateOf<String?>(null) }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(bottom = 170.dp)) {
        TopBar("Settings", onBack)
        @Composable fun head(t: String) = Text(t.uppercase(), Modifier.padding(16.dp, 18.dp, 16.dp, 8.dp), fontSize = 12.sp, fontWeight = FontWeight.SemiBold, letterSpacing = 0.8.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
        head("Account")
        AccountRow { go(Dest.Login) }
        head("Playback")
        val qs = listOf(360, 480, 720, 1080, 1440, 2160)
        Text("Default quality", Modifier.padding(horizontal = 16.dp, vertical = 4.dp), fontWeight = FontWeight.Medium)
        Segmented(qs.map { if (it == 2160) "4K" else "$it" }, qs.indexOf(Store.quality.value).coerceAtLeast(0)) { Store.setQuality(qs[it]) }
        Spacer(Modifier.height(6.dp))
        fun sw(t: String, sub: String, v: Boolean, f: (Boolean) -> Unit): @Composable () -> Unit = { ListItem({ Text(t) }, supportingContent = { Text(sub) }, trailingContent = { Switch(v, f) }, colors = ListItemDefaults.colors(containerColor = androidx.compose.ui.graphics.Color.Transparent)) }
        sw("SponsorBlock", "Skip sponsors, intros and outros automatically", Store.sponsor.value) { Store.setSponsor(it) }()
        sw("Audio mode by default", "Start videos as audio only to save data", Store.audioOnly.value) { Store.audioOnly.value = it }()
        head("Appearance")
        Text("Accent colour", Modifier.padding(horizontal = 16.dp, vertical = 4.dp), fontWeight = FontWeight.Medium)
        Row(Modifier.padding(horizontal = 16.dp, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(14.dp)) {
            Accents.forEach { (n, c) ->
                val sel = Store.accent.value == c
                Box(Modifier.size(38.dp).clip(androidx.compose.foundation.shape.CircleShape).background(androidx.compose.ui.graphics.Color(c)).then(if (sel) Modifier.border(3.dp, MaterialTheme.colorScheme.onSurface, androidx.compose.foundation.shape.CircleShape) else Modifier).clickable { Store.setAccent(c) }, contentAlignment = Alignment.Center) { if (sel) Icon(Icons.Default.Check, n, tint = androidx.compose.ui.graphics.Color.White) }
            }
        }
        head("About")
        ListItem({ Text("Check for updates") }, Modifier.clickable { scope.launch { upd = Updates.check(ctx) } }, supportingContent = { Text(upd ?: "YTlite ${BuildConfigVersion.name}") }, colors = ListItemDefaults.colors(containerColor = androidx.compose.ui.graphics.Color.Transparent))
        ListItem({ Text("Clear watch history") }, Modifier.clickable { Store.clearHistory(); Ui.toast = "History cleared" }, colors = ListItemDefaults.colors(containerColor = androidx.compose.ui.graphics.Color.Transparent))
        Text("YTlite is an unofficial client and isn't affiliated with YouTube or Google.", Modifier.padding(16.dp), fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

object BuildConfigVersion { val name: String get() = App.inst.packageManager.getPackageInfo(App.inst.packageName, 0).versionName ?: "" }

/** Reads version.json from the GitHub repo; if the Android build there is newer, offers to open its APK. */
object Updates {
    suspend fun check(ctx: android.content.Context): String = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
        try {
            val body = Net.client.newCall(okhttp3.Request.Builder().url("https://raw.githubusercontent.com/imnotfisy/YTlite/refs/heads/main/version.json").build()).execute().use { it.body?.string() } ?: return@withContext "Couldn't check"
            val j = JSONObject(body); val v = j.optString("androidVersion"); val u = j.optString("androidUrl")
            if (v.isEmpty() || u.isEmpty()) return@withContext "No Android release published yet"
            if (newer(v, BuildConfigVersion.name)) { ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(u)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); "Version $v available — opening download" }
            else "You're up to date (${BuildConfigVersion.name})"
        } catch (e: Exception) { "Couldn't check: ${e.message?.take(50)}" }
    }
    private fun newer(a: String, b: String): Boolean { val x = a.split('.').map { it.toIntOrNull() ?: 0 }; val y = b.split('.').map { it.toIntOrNull() ?: 0 }; for (i in 0 until 3) { val d = x.getOrElse(i) { 0 } - y.getOrElse(i) { 0 }; if (d != 0) return d > 0 }; return false }
}
