package io.github.bdaurat.railradar.core

import java.text.Normalizer
import java.util.Calendar
import java.util.TimeZone

/*
 * Logique RailRadar, reprise à l'identique du widget iPhone (widget/RailRadar.js) :
 * favoris « Départ > Arrivée @16 ; gare ; numéro de train », mise en avant du trajet de l'heure
 * ou d'un trajet perturbé, « Tout roule » sinon. Aucune donnée inventée : tout vient du flux.
 */

class Station(val uic: String, val name: String, val big: Boolean)

class Place(val name: String, val uics: MutableSet<String>, var big: Boolean)

sealed class Fav {
    var at = 0
    abstract val name: String
    class Route(val a: Place, val b: Place) : Fav() { override val name get() = a.name + " → " + b.name }
    class StationFav(val s: Place) : Fav() { override val name get() = s.name }
    class TrainFav(val num: String) : Fav() { override val name get() = "Train $num" }
    class Bad(override val name: String) : Fav()
}

class Row(val t: String, val x: Boolean, val st: String, val note: String, val arr: String, val k: String)

class Item(
    val name: String,
    val kind: String,
    val st: String,
    val short: String,
    val big: String? = null,
    val sub: String? = null,
    val tiny: String? = null,
    val tinySub: String? = null,
    val from: String? = null,
    val to: String? = null,
    val at: Int = 0,
    val firstDep: Long = 0,
    val rows: List<Row> = emptyList(),
)

class Result(val ts: Long, val items: List<Item>, val focus: Int, val hit: Int, val error: String? = null)

val RANK = mapOf("ok" to 0, "unknown" to 1, "delay" to 2, "major" to 3)

fun norm(s: String): String = Normalizer.normalize(s, Normalizer.Form.NFD)
    .replace(Regex("\\p{Mn}+"), "").lowercase()
    .replace(Regex("[-'’]"), " ").replace(Regex("\\s+"), " ").trim()

var zone: TimeZone = TimeZone.getDefault()

private fun cal(sec: Long) = Calendar.getInstance(zone).apply { timeInMillis = sec * 1000 }
fun hhmm(sec: Long): String { val c = cal(sec); return "%02d:%02d".format(c.get(Calendar.HOUR_OF_DAY), c.get(Calendar.MINUTE)) }
fun hourOf(sec: Long) = cal(sec).get(Calendar.HOUR_OF_DAY)
private fun mins(s: Int) = Math.round(s / 60.0).toInt()
private fun inMin(s: Long): String {
    val m = maxOf(0L, Math.round(s / 60.0))
    return if (m <= 0) "maintenant" else if (m < 60) "dans $m min" else "dans ${m / 60} h ${"%02d".format(m % 60)}"
}

/* ---------- Favoris ---------- */
fun parseFavs(param: String, stations: List<Station>): List<Fav> {
    val byKey = LinkedHashMap<String, Place>()
    for (s in stations) {
        val k = norm(s.name)
        val v = byKey.getOrPut(k) { Place(s.name, HashSet(), false) }
        v.uics.add(s.uic)
        if (s.big) v.big = true
    }
    fun best(list: List<Place>) = list.sortedWith(compareBy<Place>({ if (it.big) 0 else 1 }, { it.name.length })).firstOrNull()
    fun find(q: String): Place? {
        val k = norm(q)
        if (k.isEmpty()) return null
        byKey[k]?.let { return it }
        return best(byKey.filterKeys { it.startsWith(k) }.values.toList()) ?: best(byKey.filterKeys { it.contains(k) }.values.toList())
    }
    fun parseOne(x: String): Fav {
        if (Regex("^\\d{3,6}$").matches(x)) return Fav.TrainFav(x)
        val parts = x.split(Regex("\\s*(?:>|→|->)\\s*"))
        if (parts.size == 2) {
            val a = find(parts[0]); val b = find(parts[1])
            return if (a != null && b != null) Fav.Route(a, b) else Fav.Bad(x)
        }
        return find(x)?.let { Fav.StationFav(it) } ?: Fav.Bad(x)
    }
    return param.split(Regex("[;\\n]")).map { it.split("|")[0].trim() }.filter { it.isNotEmpty() }.take(8).map { raw ->
        val m = Regex("\\s*@\\s*(\\d{1,2})\\s*h?\\s*$", RegexOption.IGNORE_CASE).find(raw)
        val at = if (m != null) minOf(23, m.groupValues[1].toInt()) else 0
        val x = if (m != null) raw.substring(0, m.range.first).trim() else raw
        parseOne(x).also { it.at = at }
    }
}

/* ---------- Trajets ---------- */
class Dep(val num: String, val kind: String, val dep: Long, val arr: Long, val depSch: Long, val arrSch: Long, val dDelay: Int, val aDelay: Int, val canceled: Boolean)

fun departures(trips: List<Trip>, from: Place, to: Place, now: Long): List<Dep> {
    val out = ArrayList<Dep>()
    for (t in trips) {
        val i = t.stops.indexOfFirst { from.uics.contains(it.uic) }
        if (i < 0) continue
        var j = -1
        for (k in i + 1 until t.stops.size) if (to.uics.contains(t.stops[k].uic)) { j = k; break }
        if (j < 0) continue
        val a = t.stops[i]; val b = t.stops[j]
        val dep = if (a.dep != 0L) a.dep else a.arr
        val arr = if (b.arr != 0L) b.arr else b.dep
        val dDelay = if (a.dep != 0L) a.depDelay else a.arrDelay
        val aDelay = if (b.arr != 0L) b.arrDelay else b.depDelay
        val canceled = t.rel == 3 || a.skipped || b.skipped
        val d = Dep(t.num, t.kind, dep, arr, dep - dDelay, arr - aDelay, dDelay, aDelay, canceled)
        if ((d.dep >= now - 60 || (canceled && d.depSch >= now - 60)) && d.depSch <= now + 6 * 3600) out.add(d)
    }
    return out.sortedBy { it.depSch }
}

private class Verdict(val st: String, val big: String, val sub: String, val short: String, val tiny: String? = null, val tinySub: String? = null)

private fun verdict(list: List<Dep>, now: Long): Verdict {
    val real = list.filter { !it.canceled }
    val first = list.firstOrNull() ?: return Verdict("unknown", "Aucun train à l’horizon.", "Pas de train direct dans les 6 h.", "Aucun train direct")
    val firstReal = real.firstOrNull()
    if (first.canceled) {
        val s = hhmm(first.depSch)
        return Verdict(
            "major", "Le $s est supprimé.",
            if (firstReal != null) "Prochain départ réel : ${hhmm(firstReal.dep)}, ${inMin(firstReal.dep - now)}, arrivée ${hhmm(firstReal.arr)}." else "Aucun autre train direct dans les prochaines heures.",
            if (firstReal != null) "$s supprimé · plan B ${hhmm(firstReal.dep)}" else "$s supprimé",
            "$s supprimé.",
            if (firstReal != null) "Plan B : ${hhmm(firstReal.dep)}, arrivée ${hhmm(firstReal.arr)}" else "Pas d’autre train direct",
        )
    }
    val late = maxOf(first.dDelay, first.aDelay)
    if (late >= 300) {
        val fastest = real.take(4).minByOrNull { it.arr }
        val alt = if (fastest != null && fastest.num != first.num && fastest.arr < first.arr) " Le ${hhmm(fastest.depSch)} arrive avant, à ${hhmm(fastest.arr)}." else ""
        val s = hhmm(first.depSch)
        return Verdict(
            if (first.aDelay >= 1800) "major" else "delay", "Le $s a ${mins(late)} min de retard.",
            "Départ ${hhmm(first.dep)}, arrivée ${hhmm(first.arr)} au lieu de ${hhmm(first.arrSch)}.$alt",
            "$s +${mins(late)} min", "$s +${mins(late)} min", "Arrivée ${hhmm(first.arr)}",
        )
    }
    return Verdict("ok", "Tout roule.", "Prochain train à ${hhmm(first.dep)}, ${inMin(first.dep - now)}. Arrivée ${hhmm(first.arr)}.", "Prochain ${hhmm(first.dep)} · arr. ${hhmm(first.arr)}")
}

private fun rowOf(d: Dep): Row {
    val late = maxOf(d.dDelay, d.aDelay)
    return Row(
        hhmm(d.depSch), d.canceled,
        if (d.canceled) "major" else if (late >= 300) (if (d.aDelay >= 1800) "major" else "delay") else "ok",
        if (d.canceled) "SUPPRIMÉ" else if (late >= 60) "+${mins(late)} MIN" else "À L’HEURE",
        if (d.canceled) "—" else "arr. ${hhmm(d.arr)}",
        "${d.kind} ${d.num}",
    )
}

fun evaluate(f: Fav, trips: List<Trip>, now: Long, names: Map<String, String>): Item = when (f) {
    is Fav.Bad -> Item(f.name, "?", "unknown", "Introuvable")
    is Fav.Route -> {
        val list = departures(trips, f.a, f.b, now)
        val v = verdict(list, now)
        Item(f.name, "Trajet", v.st, v.short, v.big, v.sub, v.tiny, v.tinySub, f.a.name, f.b.name, f.at,
            list.firstOrNull()?.depSch ?: 0, list.take(4).map(::rowOf))
    }
    is Fav.TrainFav -> {
        val t = trips.find { it.num == f.num }
        if (t == null || t.stops.isEmpty()) Item(f.name, "Train", "unknown", "Ne circule pas aujourd’hui")
        else {
            val next = t.stops.find { (if (it.dep != 0L) it.dep else it.arr) >= now } ?: t.stops.last()
            val d = maxOf(next.depDelay, next.arrDelay)
            val dest = names[t.stops.last().uic] ?: ""
            val st = if (t.rel == 3 || d >= 1800) "major" else if (d >= 300) "delay" else "ok"
            Item("${t.kind} ${f.num} → $dest", "Train", st,
                if (t.rel == 3) "Supprimé" else if (d >= 60) "+${mins(d)} min" else "À l’heure",
                if (t.rel == 3) "Le ${f.num} est supprimé." else "Le ${f.num} a ${mins(d)} min de retard.",
                "Train vers $dest.")
        }
    }
    is Fav.StationFav -> {
        var n = 0; var late = 0; var canc = 0
        for (t in trips) for (s in t.stops) {
            val tt = if (s.dep != 0L) s.dep else s.arr
            if (!f.s.uics.contains(s.uic) || tt < now - 600 || tt > now + 3 * 3600) continue
            n++
            if (t.rel == 3 || s.skipped) canc++ else if (maxOf(s.depDelay, s.arrDelay) >= 300) late++
        }
        val st = if (canc >= 2) "major" else if (canc > 0 || late > 0) "delay" else if (n > 0) "ok" else "unknown"
        Item(f.name, "Gare", st,
            if (canc > 0) "$canc suppr. · $late en retard" else if (late > 0) "$late en retard sur $n" else if (n > 0) "$n passages, à l’heure" else "Aucun passage",
            "${f.name} : " + (if (canc > 0) "$canc suppression" + (if (canc > 1) "s" else "") else "$late train" + (if (late > 1) "s" else "") + " en retard") + ".",
            "Sur $n passages dans les 3 h.")
    }
}

/** Ensemble des gares et trains à garder lors du décodage du flux. */
fun watchList(favs: List<Fav>): Pair<Set<String>, Set<String>> {
    val watch = HashSet<String>(); val nums = HashSet<String>()
    for (f in favs) when (f) {
        is Fav.StationFav -> watch.addAll(f.s.uics)
        is Fav.Route -> { watch.addAll(f.a.uics); watch.addAll(f.b.uics) }
        is Fav.TrainFav -> nums.add(f.num)
        is Fav.Bad -> {}
    }
    return watch to nums
}

const val NEED_FAVS = "Indiquez vos favoris, par exemple : Givors > Lyon Part Dieu; Lyon Part Dieu > Givors @16"

fun compute(favs: List<Fav>, feed: Feed, stations: List<Station>, now: Long): Result {
    if (favs.isEmpty() || favs.all { it is Fav.Bad }) return Result(now, emptyList(), 0, 0, NEED_FAVS)
    val names = HashMap<String, String>()
    for (s in stations) names.putIfAbsent(s.uic, s.name)
    val items = favs.map { evaluate(it, feed.trips, now, names) }
    // Trajet de l'heure : celui dont l'heure de bascule (« @16 ») est la plus récente déjà passée.
    val hour = hourOf(now)
    val routes = items.filter { it.kind == "Trajet" }
    val active = routes.filter { it.at <= hour }.maxByOrNull { it.at } ?: routes.minByOrNull { it.at }
    // Un souci compte s'il touche le trajet de l'heure, un train suivi, ou un autre trajet dans les 2 h.
    // Les gares très fréquentées ont presque toujours un retard quelque part : elles ne déclenchent pas le bandeau.
    val hit = items.filter {
        it.kind != "Gare" && (it.st == "delay" || it.st == "major") &&
            (it === active || it.kind == "Train" || (it.firstDep != 0L && it.firstDep - now <= 2 * 3600))
    }.sortedWith(compareBy<Item>({ if (it === active) 0 else 1 }, { -(RANK[it.st] ?: 0) }))
    val focus = hit.firstOrNull() ?: active ?: items[0]
    return Result(if (feed.ts != 0L) feed.ts else now, items, items.indexOf(focus), hit.size)
}

/** stations.json de l'app : [[uic, nom, lat, lon, catégorie], …] ; « A » = grande gare. */
fun parseStationsJson(json: String): List<Station> {
    val out = ArrayList<Station>(3200)
    val re = Regex("\\[\"(\\d+)\",\"((?:[^\"\\\\]|\\\\.)*)\",[^,\\]]*,[^,\\]]*(?:,\"([^\"]*)\")?\\]")
    for (m in re.findAll(json)) {
        val name = m.groupValues[2].replace("\\\"", "\"").replace("\\\\", "\\")
        out.add(Station(m.groupValues[1], unescapeJson(name), m.groupValues[3].contains('A')))
    }
    return out
}

private fun unescapeJson(s: String): String {
    if (!s.contains("\\u")) return s
    return Regex("\\\\u([0-9a-fA-F]{4})").replace(s) { it.groupValues[1].toInt(16).toChar().toString() }
}
