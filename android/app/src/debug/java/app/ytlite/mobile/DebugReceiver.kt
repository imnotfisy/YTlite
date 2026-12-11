package app.ytlite.mobile

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.io.File

/** Debug builds only. `--es id VIDEOID [--ei mode N]` starts a download; `--es browse FEhistory` parses an account feed and logs what it found. */
class DebugReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) {
        i.getStringExtra("browse")?.let { b ->
            App.scope.launch {
                try {
                    val j = Tube.call("browse", JSONObject().put("browseId", b)); val p = Tube.parse(j)
                    File(c.getExternalFilesDir(null), "dump_$b.json").writeText(j.toString(1))
                    Log.d("YTAUTH", "$b signedIn=${Auth.signedIn} videos=${p.videos.size} channels=${p.channels.size} playlists=${p.playlists.size} token=${p.token != null} first=${p.videos.firstOrNull()?.title}")
                } catch (e: Exception) { Log.d("YTAUTH", "$b failed: ${e.message}") }
            }
            return
        }
        if (i.getBooleanExtra("account", false)) { App.scope.launch { Log.d("YTAUTH", "signedIn=${Auth.signedIn} name=${Auth.name.take(1)}*** account=${Tube.account()?.first?.take(1)}***") }; return }
        Dl.mode = i.getIntExtra("mode", 0)
        val id = i.getStringExtra("id") ?: return
        Dl.progress.remove(id); Store.downloads.removeAll { it.id == id }
        Dl.start(Vid(id, "debug $id", ""), i.getBooleanExtra("audio", true))
    }
}
