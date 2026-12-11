package app.ytlite.mobile

import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService

/** Keeps audio playing with a notification and lock-screen / headset controls while the app is in the background. */
class PlaybackService : MediaSessionService() {
    private var session: MediaSession? = null
    override fun onCreate() { super.onCreate(); session = MediaSession.Builder(this, Player.exo).build() }
    override fun onGetSession(info: MediaSession.ControllerInfo) = session
    override fun onTaskRemoved(rootIntent: android.content.Intent?) { if (!Player.exo.playWhenReady) stopSelf() }
    override fun onDestroy() { session?.release(); session = null; super.onDestroy() }
}
