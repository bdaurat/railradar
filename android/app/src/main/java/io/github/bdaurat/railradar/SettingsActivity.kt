package io.github.bdaurat.railradar

import android.app.Activity
import android.appwidget.AppWidgetManager
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.view.View
import android.widget.EditText
import android.widget.TextView
import android.widget.Toast
import io.github.bdaurat.railradar.core.Fav
import io.github.bdaurat.railradar.core.parseFavs
import kotlin.concurrent.thread

/** Réglage des favoris (même syntaxe que le widget iPhone), aussi affiché à l'ajout du widget. */
class SettingsActivity : Activity() {
    private var widgetId = AppWidgetManager.INVALID_APPWIDGET_ID

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_settings)
        widgetId = intent?.extras?.getInt(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID) ?: AppWidgetManager.INVALID_APPWIDGET_ID
        // Si l'utilisateur quitte sans enregistrer pendant l'ajout, le widget n'est pas ajouté.
        if (widgetId != AppWidgetManager.INVALID_APPWIDGET_ID) setResult(RESULT_CANCELED, Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId))

        val field = findViewById<EditText>(R.id.favs)
        val out = findViewById<TextView>(R.id.result)
        field.setText(Store.favs(this).split(';').map { it.trim() }.filter { it.isNotEmpty() }.joinToString("\n"))

        findViewById<View>(R.id.check).setOnClickListener {
            out.visibility = View.VISIBLE
            out.text = "Recherche des gares…"
            val text = field.text.toString()
            thread {
                val msg = try {
                    val favs = parseFavs(text, Store.stations(this))
                    if (favs.isEmpty()) "Aucun favori saisi."
                    else favs.joinToString("\n") { f ->
                        val at = if (f.at > 0) ", mis en avant dès ${f.at} h" else ""
                        when (f) {
                            is Fav.Route -> "✓ Trajet : ${f.a.name} → ${f.b.name}$at"
                            is Fav.StationFav -> "✓ Gare : ${f.s.name}"
                            is Fav.TrainFav -> "✓ Train n° ${f.num}"
                            is Fav.Bad -> "✗ Gare introuvable : « ${f.name} »"
                        }
                    }
                } catch (e: Exception) {
                    "Impossible de charger la liste des gares (connexion ?)."
                }
                runOnUiThread { out.text = msg }
            }
        }

        findViewById<View>(R.id.save).setOnClickListener {
            val v = field.text.toString().split('\n', ';').map { it.trim() }.filter { it.isNotEmpty() }.joinToString("; ")
            Store.setFavs(this, v)
            UpdateWorker.schedule(this)
            UpdateWorker.runNow(this)
            RailRadarWidget.redrawAll(this)
            if (widgetId != AppWidgetManager.INVALID_APPWIDGET_ID) {
                setResult(RESULT_OK, Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId))
                finish()
            } else {
                Toast.makeText(this, "Favoris enregistrés : le widget se met à jour.", Toast.LENGTH_SHORT).show()
            }
        }

        findViewById<View>(R.id.open).setOnClickListener {
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(APP_URL)))
        }
    }
}
