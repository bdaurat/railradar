package io.github.bdaurat.railradar

import android.app.Activity
import android.os.Bundle
import android.util.TypedValue
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import kotlin.concurrent.thread

/**
 * Écran de contrôle (utilisé par la CI) : affiche les trois tailles du widget telles que
 * l'écran d'accueil les dessine, avec les données réelles du moment.
 * `adb shell am start -n io.github.bdaurat.railradar/.PreviewActivity --es favs "A > B; C > D @16"`
 */
class PreviewActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        intent.getStringExtra("favs")?.let { Store.setFavs(this, it) }
        val col = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(16), dp(32), dp(16), dp(16)) }
        val status = TextView(this).apply { text = "Chargement…" }
        col.addView(status)
        setContentView(col)
        thread {
            val msg = try { Store.saveResult(this, UpdateWorker.fetch(this)); Store.setOffline(this, false); "OK" } catch (e: Exception) { "Erreur : $e" }
            runOnUiThread {
                status.text = "Aperçu du widget · $msg"
                for ((size, w, h) in listOf(Triple(0, 170, 170), Triple(1, 360, 175), Triple(2, 360, 390))) {
                    val box = FrameLayout(this)
                    box.addView(RailRadarWidget.preview(this, size).apply(this, box))
                    col.addView(box, LinearLayout.LayoutParams(dp(w), dp(h)).apply { topMargin = dp(12) })
                }
            }
        }
    }

    private fun dp(v: Int) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), resources.displayMetrics).toInt()
}
