package io.github.bdaurat.railradar

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.View
import android.widget.RemoteViews
import io.github.bdaurat.railradar.core.Item
import io.github.bdaurat.railradar.core.Result
import io.github.bdaurat.railradar.core.Row
import io.github.bdaurat.railradar.core.hhmm
import java.util.Locale

/**
 * Widget d'écran d'accueil. Trois tailles, comme sur iPhone :
 * petit (2×2), moyen (4×2), grand (4×4) ; la taille suit le redimensionnement.
 */
class RailRadarWidget : AppWidgetProvider() {

    override fun onUpdate(c: Context, mgr: AppWidgetManager, ids: IntArray) {
        ids.forEach { draw(c, mgr, it) }
        UpdateWorker.schedule(c)
        UpdateWorker.runNow(c)
    }

    override fun onAppWidgetOptionsChanged(c: Context, mgr: AppWidgetManager, id: Int, options: Bundle) = draw(c, mgr, id)

    override fun onEnabled(c: Context) { UpdateWorker.schedule(c) }

    override fun onDisabled(c: Context) { UpdateWorker.cancel(c) }

    override fun onReceive(c: Context, intent: Intent) {
        super.onReceive(c, intent)
        if (intent.action == ACTION_REFRESH) UpdateWorker.runNow(c)
    }

    companion object {
        const val ACTION_REFRESH = "io.github.bdaurat.railradar.REFRESH"

        fun redrawAll(c: Context) {
            val mgr = AppWidgetManager.getInstance(c)
            mgr.getAppWidgetIds(ComponentName(c, RailRadarWidget::class.java)).forEach { draw(c, mgr, it) }
        }

        enum class Family { SMALL, MEDIUM, LARGE }

        private fun family(mgr: AppWidgetManager, id: Int): Family {
            val o = mgr.getAppWidgetOptions(id)
            val w = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 250)
            val h = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 120)
            return when {
                w < 200 || h < 140 -> Family.SMALL
                h < 260 -> Family.MEDIUM
                else -> Family.LARGE
            }
        }

        fun draw(c: Context, mgr: AppWidgetManager, id: Int) = mgr.updateAppWidget(id, build(c, family(mgr, id)))

        /** Aperçu des trois tailles (écran de contrôle) : 0 petit, 1 moyen, 2 grand. */
        fun preview(c: Context, size: Int) = build(c, Family.values()[size])

        private fun build(c: Context, fam: Family): RemoteViews {
            val layout = when (fam) { Family.SMALL -> R.layout.widget_small; Family.MEDIUM -> R.layout.widget_medium; Family.LARGE -> R.layout.widget_large }
            val v = RemoteViews(c.packageName, layout)
            val res = Store.lastResult(c)
            val offline = Store.offline(c)

            // Toucher : ouvre l'app RailRadar ; roue : réglages ; heure : actualiser.
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            v.setOnClickPendingIntent(R.id.root, PendingIntent.getActivity(c, 0, Intent(Intent.ACTION_VIEW, Uri.parse(APP_URL + "#accueil")), flags))
            v.setOnClickPendingIntent(R.id.settings, PendingIntent.getActivity(c, 1, Intent(c, SettingsActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), flags))
            val refresh = PendingIntent.getBroadcast(c, 2, Intent(c, RailRadarWidget::class.java).setAction(ACTION_REFRESH), flags)
            v.setOnClickPendingIntent(if (fam == Family.SMALL) R.id.footer else R.id.time, refresh)

            if (res == null || res.error != null || res.items.isEmpty()) drawEmpty(c, v, fam, res, offline)
            else drawResult(c, v, fam, res, offline)
            return v
        }

        private fun up(s: String) = s.uppercase(Locale.FRANCE)
        private fun short(n: String) = if (n.length > 16) Regex("^(.{0,15}\\S*).*").replace(n, "$1") else n

        private fun bandRes(st: String) = when (st) {
            "ok" -> R.drawable.band_ok; "delay" -> R.drawable.band_delay; "major" -> R.drawable.band_major; else -> R.drawable.band_unknown
        }
        private fun colorRes(st: String) = when (st) {
            "ok" -> R.color.st_ok; "delay" -> R.color.st_delay; "major" -> R.color.st_major; else -> R.color.st_unknown
        }

        /** Couleur résolue par l'écran d'accueil (suit le thème jour/nuit) quand Android le permet. */
        private fun color(c: Context, v: RemoteViews, id: Int, res: Int) {
            if (Build.VERSION.SDK_INT >= 31) v.setColorStateList(id, "setTextColor", res) else v.setTextColor(id, c.getColor(res))
        }

        private fun title(v: RemoteViews, from: String?, to: String?, name: String) {
            if (from != null && to != null) {
                v.setTextViewText(R.id.title_from, up(short(from)))
                v.setTextViewText(R.id.title_to, up(short(to)))
                v.setViewVisibility(R.id.title_arrow, View.VISIBLE)
                v.setViewVisibility(R.id.title_to, View.VISIBLE)
            } else {
                v.setTextViewText(R.id.title_from, up(name))
                v.setViewVisibility(R.id.title_arrow, View.GONE)
                v.setViewVisibility(R.id.title_to, View.GONE)
            }
        }

        private fun band(v: RemoteViews, st: String, big: String, sub: String?) {
            v.setInt(R.id.band, "setBackgroundResource", bandRes(st))
            v.setTextViewText(R.id.big, big)
            v.setTextViewText(R.id.sub, sub ?: "")
            v.setViewVisibility(R.id.sub, if (sub.isNullOrEmpty()) View.GONE else View.VISIBLE)
        }

        private fun drawEmpty(c: Context, v: RemoteViews, fam: Family, res: Result?, offline: Boolean) {
            title(v, null, null, "RailRadar")
            val err = res?.error
            if (err != null) band(v, "unknown", "Favoris à régler", if (fam == Family.SMALL) "Touchez la roue pour choisir vos trajets." else "$err\nTouchez la roue ⚙ pour les choisir.")
            else if (offline) band(v, "unknown", "Flux indisponible", "Réessai automatique bientôt.")
            else band(v, "unknown", "Mise à jour…", "Lecture des données SNCF en direct.")
            if (fam == Family.SMALL) v.setTextViewText(R.id.footer, "Actualiser ↻") else v.setTextViewText(R.id.time, "↻")
            if (fam != Family.SMALL) hideRows(v, fam)
        }

        private val ROWS = arrayOf(
            intArrayOf(R.id.r1, R.id.r1_bar, R.id.r1_t, R.id.r1_arr, R.id.r1_k, R.id.r1_note),
            intArrayOf(R.id.r2, R.id.r2_bar, R.id.r2_t, R.id.r2_arr, R.id.r2_k, R.id.r2_note),
            intArrayOf(R.id.r3, R.id.r3_bar, R.id.r3_t, R.id.r3_arr, R.id.r3_k, R.id.r3_note),
            intArrayOf(R.id.r4, R.id.r4_bar, R.id.r4_t, R.id.r4_arr, R.id.r4_k, R.id.r4_note),
        )
        private val SEPS = intArrayOf(R.id.sep1, R.id.sep2, R.id.sep3)
        private val OTHERS = arrayOf(
            intArrayOf(R.id.o1, R.id.o1_dot, R.id.o1_name, R.id.o1_short),
            intArrayOf(R.id.o2, R.id.o2_dot, R.id.o2_name, R.id.o2_short),
            intArrayOf(R.id.o3, R.id.o3_dot, R.id.o3_name, R.id.o3_short),
        )

        private fun hideRows(v: RemoteViews, fam: Family) {
            val n = if (fam == Family.LARGE) 4 else 1
            for (i in 0 until n) v.setViewVisibility(ROWS[i][0], View.GONE)
            if (fam == Family.LARGE) {
                SEPS.forEach { v.setViewVisibility(it, View.GONE) }
                OTHERS.forEach { v.setViewVisibility(it[0], View.GONE) }
                v.setViewVisibility(R.id.others_title, View.GONE)
            }
        }

        private fun boardRow(c: Context, v: RemoteViews, ids: IntArray, r: Row, next: Boolean) {
            v.setViewVisibility(ids[0], View.VISIBLE)
            v.setViewVisibility(ids[1], if (next) View.VISIBLE else View.INVISIBLE)
            v.setTextViewText(ids[2], r.t)
            color(c, v, ids[2], if (r.x) R.color.faint else R.color.ink)
            v.setTextViewText(ids[3], r.arr)
            v.setTextViewText(ids[4], r.k)
            v.setTextViewText(ids[5], r.note)
            color(c, v, ids[5], colorRes(r.st))
        }

        private fun drawResult(c: Context, v: RemoteViews, fam: Family, res: Result, offline: Boolean) {
            val items = res.items
            val f: Item = items.getOrElse(res.focus) { items[0] }
            val allOk = res.hit == 0
            val others = items.filterIndexed { i, _ -> i != res.focus }

            // En-tête : le trajet mis en avant, en capitales condensées comme dans l'app.
            title(v, f.from, f.to, f.name)
            if (fam != Family.SMALL) v.setTextViewText(R.id.time, (if (offline) "Hors ligne " else "") + hhmm(res.ts) + " ↻")

            // Bandeau : « Tout roule » si tous les favoris vont bien, sinon le problème et le plan B.
            var big = f.big ?: "Tout roule."
            var sub = f.sub ?: ""
            val quiet = allOk && items.none { it.rows.isNotEmpty() }
            if (quiet) {
                big = "Pas de train d’ici 6 h."
                sub = "Le widget se met à jour tout seul : l’état de vos trajets apparaîtra avant vos premiers trains."
            } else if (allOk) {
                big = "Tout roule."
                sub = if (f.rows.isNotEmpty()) f.short + (if (items.size > 1) " · ${items.size} favoris OK" else "")
                else "${items.size} favori${if (items.size > 1) "s" else ""}, rien à signaler."
            } else if (fam == Family.SMALL) {
                big = f.tiny ?: big
                sub = f.tinySub ?: f.short
            }
            band(v, if (quiet) "unknown" else if (allOk) "ok" else f.st, big, sub)

            if (fam == Family.SMALL) {
                v.setTextViewText(R.id.footer, (if (offline) "Hors ligne · " else "Màj ") + hhmm(res.ts) + (if (res.hit > 1) " · ${res.hit} touchés" else ""))
                return
            }
            hideRows(v, fam)
            if (fam == Family.MEDIUM) {
                // Le prochain départ réel (le plan B s'il y a un souci), comme sur le tableau de l'app.
                val r = if (allOk) f.rows.firstOrNull() else f.rows.firstOrNull { !it.x }
                if (r != null) boardRow(c, v, ROWS[0], r, !allOk)
                return
            }
            val rows = f.rows.take(4)
            val nextIdx = rows.indexOfFirst { !it.x }
            rows.forEachIndexed { i, r ->
                boardRow(c, v, ROWS[i], r, i == nextIdx && !allOk)
                if (i < rows.size - 1) v.setViewVisibility(SEPS[i], View.VISIBLE)
            }
            if (others.isNotEmpty()) {
                v.setViewVisibility(R.id.others_title, View.VISIBLE)
                others.take(3).forEachIndexed { i, o ->
                    val ids = OTHERS[i]
                    v.setViewVisibility(ids[0], View.VISIBLE)
                    color(c, v, ids[1], colorRes(o.st))
                    v.setTextViewText(ids[2], o.name)
                    v.setTextViewText(ids[3], o.short)
                }
            }
        }
    }
}
