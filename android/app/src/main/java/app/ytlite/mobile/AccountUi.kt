package app.ytlite.mobile

import android.annotation.SuppressLint
import android.webkit.CookieManager
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import coil.compose.AsyncImage
import kotlinx.coroutines.launch

private const val MOBILE_UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"
private const val LOGIN_URL = "https://accounts.google.com/ServiceLogin?service=youtube&uilel=3&passive=true&continue=https%3A%2F%2Fwww.youtube.com%2Fsignin%3Faction_handle_signin%3Dtrue%26app%3Ddesktop%26next%3D%252F&hl=en"

/** Google's own sign-in page in a web view. You type your details there; YTlite only keeps the YouTube session cookies it ends up with. */
@SuppressLint("SetJavaScriptEnabled")
@Composable
fun LoginScreen(onDone: () -> Unit) {
    BackHandler { onDone() }
    var finished by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxSize()) {
        TopBar("Sign in", onDone)
        AndroidView(modifier = Modifier.weight(1f).fillMaxWidth().navigationBarsPadding(), factory = { c ->
            WebView(c).apply {
                settings.javaScriptEnabled = true; settings.domStorageEnabled = true; settings.userAgentString = MOBILE_UA
                CookieManager.getInstance().setAcceptCookie(true); CookieManager.getInstance().setAcceptThirdPartyCookies(this, true)
                webViewClient = object : WebViewClient() {
                    override fun onPageFinished(v: WebView, url: String) {
                        if (finished || !url.contains("youtube.com")) return
                        val ck = CookieManager.getInstance().getCookie("https://www.youtube.com") ?: return
                        if (ck.contains("SAPISID=") || ck.contains("__Secure-3PAPISID=")) {
                            finished = true; CookieManager.getInstance().flush(); Auth.signIn(ck)
                            App.scope.launch { Tube.account()?.let { (n, a) -> Auth.profile(n, a) } }
                            Ui.toast = "Signed in"; onDone()
                        }
                    }
                }
                loadUrl(LOGIN_URL)
            }
        })
    }
}

/** Any YouTube list from your account: Watch later, Liked videos, History, a playlist. */
@Composable
fun YtListScreen(title: String, browseId: String, onBack: () -> Unit, onChannel: (String) -> Unit) {
    val feed = remember(browseId) { Feed({ Tube.page(Tube.browse(browseId)) }, { p -> Tube.page(Tube.more(p.url!!)) }) }
    Column(Modifier.fillMaxSize()) {
        TopBar(title, onBack)
        FeedList(feed, onChannel = onChannel, empty = "Nothing here.")
    }
}

@Composable
fun PlaylistsScreen(onBack: () -> Unit, open: (Plist) -> Unit) {
    var lists by remember { mutableStateOf<List<Plist>?>(null) }
    var err by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(Unit) { try { lists = Tube.browse("FEplaylist_aggregation").playlists } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { err = e.message } }
    Column(Modifier.fillMaxSize()) {
        TopBar("Playlists", onBack)
        when {
            err != null -> Empty(Icons.Default.ErrorOutline, "Couldn't load", err!!)
            lists == null -> Box(Modifier.fillMaxSize(), Alignment.Center) { CircularProgressIndicator() }
            lists!!.isEmpty() -> Empty(Icons.Default.QueueMusic, "No playlists", "Playlists from your YouTube account show up here.")
            else -> LazyColumn(contentPadding = PaddingValues(bottom = 170.dp)) {
                items(lists!!, key = { it.id }) { p ->
                    ListItem({ Text(p.title, maxLines = 2, overflow = TextOverflow.Ellipsis, fontWeight = FontWeight.Medium) }, Modifier.clickable { open(p) }, supportingContent = { if (p.count.isNotEmpty()) Text(p.count) },
                        leadingContent = { AsyncImage(p.thumb, null, Modifier.width(104.dp).aspectRatio(16f / 9f).clip(androidx.compose.foundation.shape.RoundedCornerShape(10.dp)), contentScale = androidx.compose.ui.layout.ContentScale.Crop) },
                        colors = ListItemDefaults.colors(containerColor = androidx.compose.ui.graphics.Color.Transparent))
                }
            }
        }
    }
}

/** Settings block: who you're signed in as, or a sign-in button. */
@Composable
fun AccountRow(onSignIn: () -> Unit) {
    if (Auth.signedIn) {
        ListItem({ Text(Auth.name.ifEmpty { "Signed in" }, fontWeight = FontWeight.SemiBold) }, supportingContent = { Text("YouTube account connected") },
            leadingContent = { Avatar(Auth.avatar, Auth.name.ifEmpty { "Y" }, 44) },
            trailingContent = { Pill(null, "Sign out") { Auth.signOut(); Ui.toast = "Signed out" } }, colors = ListItemDefaults.colors(containerColor = androidx.compose.ui.graphics.Color.Transparent))
    } else {
        ListItem({ Text("Sign in with Google", fontWeight = FontWeight.SemiBold) }, Modifier.clickable { onSignIn() }, supportingContent = { Text("Your recommendations, subscriptions, history and playlists") },
            leadingContent = { Icon(Icons.Default.AccountCircle, null, Modifier.size(44.dp), tint = MaterialTheme.colorScheme.primary) },
            trailingContent = { Pill(null, "Sign in", filled = true, onClick = onSignIn) }, colors = ListItemDefaults.colors(containerColor = androidx.compose.ui.graphics.Color.Transparent))
    }
}
