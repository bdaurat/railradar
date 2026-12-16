package io.github.bdaurat.railradar.core

/**
 * Décodage minimal du flux GTFS-RT « Trip Updates » (protobuf), sans dépendance.
 * Même lecture que le widget iPhone : on ne garde que les trains utiles aux favoris.
 */
class Stop(
    val uic: String,
    val arr: Long,
    val dep: Long,
    val arrDelay: Int,
    val depDelay: Int,
    val skipped: Boolean,
)

class Trip(val id: String, val rel: Int, val num: String, val kind: String, val stops: List<Stop>)

class Feed(val ts: Long, val trips: List<Trip>)

private val KIND = mapOf(
    "Train TER" to "TER", "TGV INOUI" to "TGV INOUI", "Car TER" to "Car TER", "INTERCITES" to "Intercités",
    "OUIGO" to "OUIGO", "ICE" to "ICE", "Lyria" to "Lyria", "TramTrain" to "Tram-train", "Train" to "Train",
    "Car à réservation" to "Car", "Navette" to "Navette",
)

private class Reader(val b: ByteArray, var p: Int, val end: Int) {
    fun more() = p < end
    fun varint(): Long {
        var r = 0L
        var shift = 0
        while (true) {
            val x = b[p++].toInt() and 0xFF
            if (shift < 64) r = r or ((x and 0x7F).toLong() shl shift)
            shift += 7
            if (x and 0x80 == 0) return r
        }
    }

    /** Parcourt les champs ; pour un champ « longueur délimitée », [onBytes] reçoit (début, fin). */
    inline fun fields(onVarint: (Int, Long) -> Unit, onBytes: (Int, Int, Int) -> Unit) {
        while (p < end) {
            val key = varint()
            val f = (key ushr 3).toInt()
            when ((key and 7).toInt()) {
                0 -> onVarint(f, varint())
                2 -> {
                    val len = varint().toInt()
                    val s = p
                    p += len
                    onBytes(f, s, s + len)
                }
                1 -> p += 8
                5 -> p += 4
                else -> throw IllegalStateException("protobuf invalide")
            }
        }
    }
}

private fun str(b: ByteArray, s: Int, e: Int) = String(b, s, e - s, Charsets.UTF_8)

fun decodeTripUpdates(b: ByteArray, keep: (Trip) -> Boolean): Feed {
    var ts = 0L
    val trips = ArrayList<Trip>()
    Reader(b, 0, b.size).fields({ _, _ -> }) { f, s, e ->
        if (f == 1) Reader(b, s, e).fields({ f2, v -> if (f2 == 3) ts = v }) { _, _, _ -> }
        if (f != 2) return@fields
        Reader(b, s, e).fields({ _, _ -> }) entity@{ f2, s2, e2 ->
            if (f2 != 3) return@entity
            var id = ""
            var rel = 0
            var kind: String? = null
            val stops = ArrayList<Stop>()
            Reader(b, s2, e2).fields({ _, _ -> }) { f3, s3, e3 ->
                if (f3 == 1) Reader(b, s3, e3).fields({ f4, v -> if (f4 == 4) rel = v.toInt() }) { f4, s4, e4 -> if (f4 == 1) id = str(b, s4, e4) }
                if (f3 == 2) {
                    var uic = ""
                    var arr = 0L
                    var dep = 0L
                    var arrDelay = 0
                    var depDelay = 0
                    var skipped = false
                    Reader(b, s3, e3).fields({ f4, v -> if (f4 == 5) skipped = v == 1L }) { f4, s4, e4 ->
                        if (f4 == 2 || f4 == 3) Reader(b, s4, e4).fields({ f5, v ->
                            if (f5 == 1) { if (f4 == 2) arrDelay = v.toInt() else depDelay = v.toInt() }
                            if (f5 == 2) { if (f4 == 2) arr = v else dep = v }
                        }) { _, _, _ -> }
                        if (f4 == 4) {
                            val sid = str(b, s4, e4)
                            val i = sid.lastIndexOf('-')
                            uic = sid.substring(i + 1)
                            if (kind == null && i > 0) kind = KIND[sid.substring(0, i).replace("StopPoint:OCE", "")]
                        }
                    }
                    stops.add(Stop(uic, arr, dep, arrDelay, depDelay, skipped))
                }
            }
            val m = Regex("^OCESN(\\d+)").find(id)
            val trip = Trip(id, rel, m?.groupValues?.get(1) ?: "", kind ?: "Train", stops)
            if (keep(trip)) trips.add(trip)
        }
    }
    return Feed(ts, trips)
}
