package app.ytlite.mobile

import android.app.Application
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import org.schabi.newpipe.extractor.NewPipe
import org.schabi.newpipe.extractor.localization.ContentCountry
import org.schabi.newpipe.extractor.localization.Localization

class App : Application() {
    override fun onCreate() {
        super.onCreate()
        inst = this
        NewPipe.init(Net, Localization("en", "US"), ContentCountry("US"))
        Store.init(this); Auth.init()
    }
    companion object {
        lateinit var inst: App
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    }
}
