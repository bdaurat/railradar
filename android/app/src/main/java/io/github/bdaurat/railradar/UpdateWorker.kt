package io.github.bdaurat.railradar

import android.content.Context
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import io.github.bdaurat.railradar.core.Result as RRResult
import io.github.bdaurat.railradar.core.compute
import io.github.bdaurat.railradar.core.decodeTripUpdates
import io.github.bdaurat.railradar.core.NEED_FAVS
import io.github.bdaurat.railradar.core.parseFavs
import io.github.bdaurat.railradar.core.watchList
import io.github.bdaurat.railradar.core.zone
import java.util.TimeZone
import java.util.concurrent.TimeUnit

/** Télécharge le flux SNCF, calcule l'état des favoris et redessine les widgets. */
class UpdateWorker(ctx: Context, params: WorkerParameters) : Worker(ctx, params) {

    override fun doWork(): Result {
        val c = applicationContext
        return try {
            Store.saveResult(c, fetch(c))
            Store.setOffline(c, false)
            RailRadarWidget.redrawAll(c)
            Result.success()
        } catch (e: Exception) {
            // Hors ligne : on garde le dernier état réel, signalé comme tel.
            Store.setOffline(c, true)
            RailRadarWidget.redrawAll(c)
            if (runAttemptCount < 2) Result.retry() else Result.failure()
        }
    }

    companion object {
        private const val PERIODIC = "railradar-periodic"
        private const val NOW = "railradar-now"

        fun fetch(c: Context): RRResult {
            zone = TimeZone.getDefault()
            val now = System.currentTimeMillis() / 1000
            val param = Store.favs(c)
            if (param.isBlank()) return RRResult(now, emptyList(), 0, 0, NEED_FAVS)
            val stations = Store.stations(c)
            val favs = parseFavs(param, stations)
            val (watch, nums) = watchList(favs)
            val bytes = Store.download(FEED_URL)
            val feed = decodeTripUpdates(bytes) { t -> nums.contains(t.num) || t.stops.any { watch.contains(it.uic) } }
            return compute(favs, feed, stations, now)
        }

        private val net = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()

        /** Mise à jour toutes les 15 min (minimum permis par Android). */
        fun schedule(c: Context) {
            val req = PeriodicWorkRequestBuilder<UpdateWorker>(15, TimeUnit.MINUTES).setConstraints(net).build()
            WorkManager.getInstance(c).enqueueUniquePeriodicWork(PERIODIC, ExistingPeriodicWorkPolicy.KEEP, req)
        }

        fun runNow(c: Context) {
            val req = OneTimeWorkRequestBuilder<UpdateWorker>().setConstraints(net).build()
            WorkManager.getInstance(c).enqueueUniqueWork(NOW, ExistingWorkPolicy.REPLACE, req)
        }

        fun cancel(c: Context) { WorkManager.getInstance(c).cancelUniqueWork(PERIODIC) }
    }
}
