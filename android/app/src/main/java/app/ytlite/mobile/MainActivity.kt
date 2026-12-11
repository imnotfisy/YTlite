package app.ytlite.mobile

import android.Manifest
import android.app.PictureInPictureParams
import android.content.Intent
import android.content.res.Configuration
import android.os.Build
import android.os.Bundle
import android.util.Rational
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.*
import androidx.compose.animation.core.*
import androidx.compose.foundation.Canvas
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.ui.geometry.*
import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay

sealed class Dest {
    data class Channel(val url: String) : Dest()
    data class YtList(val title: String, val id: String) : Dest()
    object Login : Dest(); object Playlists : Dest()
    object Search : Dest(); object History : Dest(); object Downloads : Dest(); object Queue : Dest(); object Settings : Dest()
}

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        handle(intent)
        setContent { YtTheme { Root() } }
    }
    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); handle(intent) }

    private fun handle(i: Intent?) {
        val text = when (i?.action) { Intent.ACTION_VIEW -> i.dataString; Intent.ACTION_SEND -> i.getStringExtra(Intent.EXTRA_TEXT); else -> null } ?: return
        Regex("""(?:v=|youtu\.be/|shorts/|embed/)([\w-]{11})""").find(text)?.groupValues?.get(1)?.let { Player.open(Vid(it, "Loading…", "")) }
    }

    override fun onUserLeaveHint() {
        if (Player.expanded && Player.playing && !Player.audioOnly && Build.VERSION.SDK_INT >= 26)
            runCatching { enterPictureInPictureMode(PictureInPictureParams.Builder().setAspectRatio(Rational(16, 9)).build()) }
    }
    override fun onPictureInPictureModeChanged(isInPictureInPictureMode: Boolean, newConfig: Configuration) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig); inPip = isInPictureInPictureMode
    }
}

/** Launch animation, same idea as the desktop splash: the logo pops in, the play button scales up, the wordmark slides up, a ring ripples out. */
@Composable
fun Splash(onDone: () -> Unit) {
    val rect = remember { Animatable(0f) }; val play = remember { Animatable(0f) }; val word = remember { Animatable(0f) }; val out = remember { Animatable(1f) }
    val ring = rememberInfiniteTransition(label = "ring").animateFloat(0f, 1f, infiniteRepeatable(tween(1500, easing = LinearOutSlowInEasing)), label = "r")
    LaunchedEffect(Unit) {
        rect.animateTo(1f, tween(480, easing = FastOutSlowInEasing))
        play.animateTo(1f, spring(dampingRatio = 0.55f, stiffness = 300f))
        word.animateTo(1f, tween(380, easing = FastOutSlowInEasing))
        delay(520); out.animateTo(0f, tween(420)); onDone()
    }
    val bg = MaterialTheme.colorScheme.background
    Box(Modifier.fillMaxSize().graphicsLayer { alpha = out.value }.background(bg), contentAlignment = Alignment.Center) {
        Canvas(Modifier.fillMaxSize()) {
            val r = size.minDimension * 0.45f
            drawCircle(Brush.radialGradient(listOf(Violet.copy(alpha = 0.18f), Color.Transparent), center, r), r)
            val rr = 60.dp.toPx() + ring.value * 90.dp.toPx()
            drawCircle(Violet.copy(alpha = (1f - ring.value) * 0.45f * rect.value), rr, style = androidx.compose.ui.graphics.drawscope.Stroke(2.dp.toPx()), center = center)
        }
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Canvas(Modifier.size(96.dp).graphicsLayer { scaleX = 0.35f + 0.65f * rect.value; scaleY = scaleX; rotationZ = (1f - rect.value) * -8f; alpha = rect.value }) {
                val k = size.width / 32f
                drawRoundRect(Violet, Offset(1f * k, 6f * k), Size(30f * k, 20f * k), CornerRadius(6.5f * k, 6.5f * k))
                val p = Path().apply { moveTo(13f * k, 11.5f * k); lineTo(13f * k, 20.5f * k); lineTo(21f * k, 16f * k); close() }
                withTransform({ scale(play.value, play.value, Offset(size.width / 2f, size.height / 2f)) }) { drawPath(p, Color.White) }
            }
            Box(Modifier.padding(top = 18.dp).graphicsLayer { alpha = word.value; translationY = (1f - word.value) * 40f }) { Wordmark(30.sp) }
        }
    }
}

@Composable
fun Root() {
    val notif = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {}
    LaunchedEffect(Unit) { if (Build.VERSION.SDK_INT >= 33) notif.launch(Manifest.permission.POST_NOTIFICATIONS) }
    var tab by rememberSaveable { mutableStateOf(0) }
    var splash by rememberSaveable { mutableStateOf(true) }
    val stack = remember { mutableStateListOf<Dest>() }
    val homeFeed = remember(Auth.signedIn) { newHomeFeed() }
    val homeState = rememberLazyListState()
    val onChannel: (String) -> Unit = { stack.add(Dest.Channel(it)) }
    val back: () -> Unit = { if (stack.isNotEmpty()) stack.removeAt(stack.lastIndex) }

    if (inPip) { WatchPage(onChannel); return }
    BackHandler(stack.isNotEmpty() && !Player.expanded) { back() }

    CompositionLocalProvider(LocalContentColor provides MaterialTheme.colorScheme.onBackground) {
    Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)) {
        Box(Modifier.fillMaxSize()) {
            AnimatedContent(Pair(tab, stack.lastOrNull()), transitionSpec = {
                (fadeIn(tween(240, 60)) + slideInVertically(tween(300, easing = FastOutSlowInEasing)) { it / 28 }) togetherWith fadeOut(tween(120))
            }, label = "route") { (t, d) ->
                when (d) {
                    null -> when (t) {
                        0 -> HomeScreen(homeFeed, homeState, onChannel) { stack.add(Dest.Search) }
                        1 -> FollowingScreen(onChannel)
                        else -> LibraryScreen { stack.add(it) }
                    }
                    is Dest.Channel -> key(d.url) { ChannelScreen(d.url, back, onChannel) }
                    Dest.Search -> SearchScreen(back, onChannel)
                    Dest.History -> HistoryScreen(back, onChannel)
                    Dest.Downloads -> DownloadsScreen(back, onChannel)
                    Dest.Queue -> QueueScreen(back)
                    Dest.Settings -> SettingsScreen(back) { stack.add(it) }
                    Dest.Login -> LoginScreen(back)
                    is Dest.YtList -> key(d.id) { YtListScreen(d.title, d.id, back, onChannel) }
                    Dest.Playlists -> PlaylistsScreen(back) { stack.add(Dest.YtList(it.title, "VL" + it.id)) }
                }
            }
        }
        Column(Modifier.align(Alignment.BottomCenter).fillMaxWidth().navigationBarsPadding().padding(horizontal = 14.dp).padding(bottom = 10.dp)) {
            if (Player.cur != null && !Player.expanded) { MiniPlayer(Modifier.padding(horizontal = 0.dp)); Spacer(Modifier.height(8.dp)) }
            FloatingBar(tab, stack.isEmpty()) { tab = it; stack.clear() }
        }
        AnimatedVisibility(Player.expanded && Player.cur != null, enter = slideInVertically(tween(320, easing = FastOutSlowInEasing)) { it } + fadeIn(), exit = slideOutVertically(tween(260)) { it } + fadeOut()) { WatchPage(onChannel) }
        var shown by remember { mutableStateOf("") }
        LaunchedEffect(Ui.toast) { Ui.toast?.let { m -> shown = m; delay(2600); if (Ui.toast == m) Ui.toast = null } }
        AnimatedVisibility(Ui.toast != null, Modifier.align(Alignment.BottomCenter).padding(bottom = 170.dp, start = 24.dp, end = 24.dp), enter = slideInVertically(tween(260)) { it / 2 } + fadeIn(tween(200)), exit = slideOutVertically(tween(200)) { it / 3 } + fadeOut(tween(180))) {
            Surface(shape = androidx.compose.foundation.shape.RoundedCornerShape(14.dp), color = MaterialTheme.colorScheme.surfaceContainerHigh, border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant), shadowElevation = 12.dp) {
                Text(shown, Modifier.padding(horizontal = 18.dp, vertical = 12.dp), fontSize = 14.sp, color = MaterialTheme.colorScheme.onSurface)
            }
        }
        if (splash) Splash { splash = false }
    }
    }
}

/** Floating pill navigation: the selected tab grows to show its label, in the accent tint. */
@Composable
fun FloatingBar(tab: Int, active: Boolean, onSelect: (Int) -> Unit) {
    val items = listOf(Triple("Home", Icons.Filled.Home, Icons.Outlined.Home), Triple("Following", Icons.Filled.Notifications, Icons.Outlined.Notifications), Triple("Library", Icons.Filled.VideoLibrary, Icons.Outlined.VideoLibrary))
    val acc = MaterialTheme.colorScheme.primary
    val shape = androidx.compose.foundation.shape.RoundedCornerShape(32.dp)
    Row(Modifier.fillMaxWidth().shadow(20.dp, shape, ambientColor = Color.Black, spotColor = Color.Black).clip(shape).background(MaterialTheme.colorScheme.surfaceContainerHigh)
        .border(1.dp, MaterialTheme.colorScheme.outlineVariant, shape).padding(6.dp), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        items.forEachIndexed { i, (label, on, off) ->
            val sel = active && tab == i
            val w by animateFloatAsState(if (sel) 1.7f else 1f, spring(dampingRatio = 0.8f, stiffness = 380f), label = "w")
            val bg by animateColorAsState(if (sel) acc.copy(alpha = 0.16f) else Color.Transparent, tween(220), label = "bg")
            Row(Modifier.weight(w).height(52.dp).clip(androidx.compose.foundation.shape.RoundedCornerShape(26.dp)).background(bg).clickable(remember { androidx.compose.foundation.interaction.MutableInteractionSource() }, null) { onSelect(i) },
                horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically) {
                Icon(if (sel) on else off, label, tint = if (sel) acc else MaterialTheme.colorScheme.onSurfaceVariant)
                AnimatedVisibility(sel, enter = fadeIn(tween(200)) + expandHorizontally(tween(260)), exit = fadeOut(tween(120)) + shrinkHorizontally(tween(200))) {
                    Text(label, Modifier.padding(start = 8.dp), color = acc, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, maxLines = 1)
                }
            }
        }
    }
}
