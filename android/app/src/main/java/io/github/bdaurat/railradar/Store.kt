package io.github.bdaurat.railradar

import android.content.Context
import io.github.bdaurat.railradar.core.Item
import io.github.bdaurat.railradar.core.Result
import io.github.bdaurat.railradar.core.Row
import io.github.bdaurat.railradar.core.Station
import io.github.bdaurat.railradar.core.parseStationsJson
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

const val APP_URL = "https://bdaurat.github.io/railradar/"
const val FEED_URL = "https://proxy.transport.data.gouv.fr/resource/sncf-gtfs-rt-trip-updates"

/** Réglages et cache local (favoris, gares, dernier résultat affiché). */
object Store {
    private fun prefs(c: Context) = c.getSharedPreferences("railradar", Context.MODE_PRIVATE)

    fun favs(c: Context): String = prefs(c).getString("favs", "") ?: ""
    fun setFavs(c: Context, v: String) = prefs(c).edit().putString("favs", v).apply()

    /** Téléchargement HTTP simple (gzip géré par le système). */
    fun download(url: String, timeoutMs: Int = 25_000): ByteArray {
        val conn = URL(url).openConnection() as HttpURLConnection
        conn.connectTimeout = timeoutMs
        conn.readTimeout = timeoutMs
        conn.setRequestProperty("User-Agent", "RailRadar-Android/1.0")
        try {
            if (conn.responseCode != 200) throw java.io.IOException("HTTP ${conn.responseCode}")
            return conn.inputStream.use { it.readBytes() }
        } finally {
            conn.disconnect()
        }
    }

    /** Liste des gares de l'app RailRadar, gardée 7 jours. */
    fun stations(c: Context): List<Station> {
        val f = File(c.filesDir, "stations.json")
        val fresh = f.exists() && System.currentTimeMillis() - f.lastModified() < 7 * 86_400_000L
        if (!fresh) {
            try {
                val b = download(APP_URL + "stations.json")
                f.writeBytes(b)
            } catch (e: Exception) {
                if (!f.exists()) throw e
            }
        }
        return parseStationsJson(f.readText())
    }

    fun saveResult(c: Context, r: Result) = File(c.filesDir, "last.json").writeText(toJson(r).toString())
    fun lastResult(c: Context): Result? = try {
        File(c.filesDir, "last.json").takeIf { it.exists() }?.let { fromJson(JSONObject(it.readText())) }
    } catch (e: Exception) { null }

    fun setOffline(c: Context, v: Boolean) = prefs(c).edit().putBoolean("offline", v).apply()
    fun offline(c: Context) = prefs(c).getBoolean("offline", false)

    private fun toJson(r: Result) = JSONObject().apply {
        put("ts", r.ts); put("focus", r.focus); put("hit", r.hit); r.error?.let { put("error", it) }
        put("items", JSONArray().apply {
            r.items.forEach { i ->
                put(JSONObject().apply {
                    put("name", i.name); put("kind", i.kind); put("st", i.st); put("short", i.short)
                    i.big?.let { put("big", it) }; i.sub?.let { put("sub", it) }
                    i.tiny?.let { put("tiny", it) }; i.tinySub?.let { put("tinySub", it) }
                    i.from?.let { put("from", it) }; i.to?.let { put("to", it) }
                    put("at", i.at); put("firstDep", i.firstDep)
                    put("rows", JSONArray().apply {
                        i.rows.forEach { w -> put(JSONObject().apply { put("t", w.t); put("x", w.x); put("st", w.st); put("note", w.note); put("arr", w.arr); put("k", w.k) }) }
                    })
                })
            }
        })
    }

    private fun JSONObject.str(k: String): String? = if (has(k)) getString(k) else null

    private fun fromJson(o: JSONObject): Result {
        val items = ArrayList<Item>()
        val a = o.getJSONArray("items")
        for (n in 0 until a.length()) {
            val i = a.getJSONObject(n)
            val rows = ArrayList<Row>()
            val ra = i.getJSONArray("rows")
            for (m in 0 until ra.length()) {
                val w = ra.getJSONObject(m)
                rows.add(Row(w.getString("t"), w.getBoolean("x"), w.getString("st"), w.getString("note"), w.getString("arr"), w.getString("k")))
            }
            items.add(Item(i.getString("name"), i.getString("kind"), i.getString("st"), i.getString("short"),
                i.str("big"), i.str("sub"), i.str("tiny"), i.str("tinySub"), i.str("from"), i.str("to"),
                i.getInt("at"), i.getLong("firstDep"), rows))
        }
        return Result(o.getLong("ts"), items, o.getInt("focus"), o.getInt("hit"), o.str("error"))
    }
}
