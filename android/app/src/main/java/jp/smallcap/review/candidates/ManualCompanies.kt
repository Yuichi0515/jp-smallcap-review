package jp.smallcap.review.candidates

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import jp.smallcap.review.RestReader
import jp.smallcap.review.RestWriter
import jp.smallcap.review.enc
import jp.smallcap.review.holdings.stockLabel
import jp.smallcap.review.hypotheses.createdDateJst
import jp.smallcap.review.inList
import jp.smallcap.review.stocks.VERDICT
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put

const val MANUAL_LOAD_ERROR = "追加した会社を読み込めませんでした"
const val MANUAL_SEARCH_ERROR = "会社を探せませんでした。時間をおいてもう一度試してください"
const val MANUAL_SAVE_ERROR = "保存できませんでした。時間をおいてもう一度試してください"

/** search_companies が返す件数の上限 */
const val SEARCH_LIMIT = 10
private const val QUERY_MAX_LENGTH = 50

/** 検索で見つかった会社 */
data class FoundCompany(val code: String, val name: String, val market: String)

/** 自分で追加した会社（Web の ManualCompany と同じ）。lastReport は「日付 に分析（結論）」。まだなら null */
data class ManualCompany(
    val code: String,
    val name: String,
    val marketCap: Double?,
    val temperature: String?,
    val lastReport: String?,
)

private fun JsonObject.str(key: String): String? = (this[key] as? JsonPrimitive)?.takeIf { it !is JsonNull }?.content

private fun RestReader.rows(path: String): List<JsonObject> =
    (Json.parseToJsonElement(get(path)) as JsonArray).map { it.jsonObject }

/** 証券コードか会社名の一部で探す。全角と半角の違いなどは DB の関数が吸収する */
fun searchCompanies(rest: RestReader, query: String): List<FoundCompany> =
    rest.rows("rpc/search_companies?q=" + enc(query.trim().take(QUERY_MAX_LENGTH))).mapNotNull { r ->
        r.str("code")?.let { FoundCompany(it, stockLabel(r.str("name"), it), r.str("market") ?: "市場は不明") }
    }

/** 会社を足す。user_id は DB の既定値（auth.uid()）が入る。もう足してあれば何もしない */
fun addCompany(rest: RestWriter, code: String) =
    rest.send("POST", "manual_candidates?on_conflict=user_id,code", buildJsonObject { put("code", code) }.toString())

/** 一覧から外す。分析や仮説は残る */
fun removeCompany(rest: RestWriter, code: String) = rest.send("DELETE", "manual_candidates?code=eq." + enc(code), null)

/** 追加した会社を新しい順に、最新の指標と最後の分析をつけて読む。指標と分析は、読めなくても一覧を出す */
fun loadManualCompanies(rest: RestReader): List<ManualCompany> {
    val added = rest.rows("manual_candidates?select=" + enc("code,stocks(name)") + "&order=created_at.desc")
    val codes = added.mapNotNull { it.str("code") }
    if (codes.isEmpty()) return emptyList()
    // 新しい順なので、会社ごとに最初の行が最新
    fun latest(path: String): Map<String?, JsonObject> =
        runCatching { rest.rows("$path&code=${inList(codes)}") }.getOrDefault(emptyList())
            .groupBy { it.str("code") }.mapValues { it.value.first() }
    val metrics = latest("metrics_daily?select=code,market_cap,temperature&order=metric_date.desc&limit=1000")
    val reports = latest("analysis_reports?select=code,verdict,created_at&order=created_at.desc&limit=1000")
    return added.mapNotNull { r ->
        val code = r.str("code") ?: return@mapNotNull null
        val report = reports[code]
        ManualCompany(
            code = code,
            name = stockLabel((r["stocks"] as? JsonObject)?.str("name"), code),
            marketCap = metrics[code]?.str("market_cap")?.toDoubleOrNull(),
            temperature = metrics[code]?.str("temperature"),
            lastReport =
                report?.let {
                    val verdict = it.str("verdict") ?: ""
                    "${createdDateJst(it.str("created_at") ?: "")} に分析（${VERDICT[verdict] ?: verdict}）"
                },
        )
    }
}

/** found は、同じ言葉に当てはまる会社が複数あるときの選択肢。busy のあいだは押せない */
data class ManualState(
    val query: String = "",
    val busy: Boolean = false,
    val rows: List<ManualCompany>? = null,
    val found: List<FoundCompany> = emptyList(),
    val message: String? = null,
    val error: String? = null,
)

class ManualCompaniesViewModel(private val reader: RestReader, private val writer: RestWriter) : ViewModel() {
    private val _state = MutableStateFlow(ManualState())
    val state: StateFlow<ManualState> = _state

    fun setQuery(query: String) {
        _state.value = _state.value.copy(query = query)
    }

    /** 一覧を読み直す。読み直すあいだも、前の内容を出しておく */
    fun load() {
        viewModelScope.launch { reload() }
    }

    /** 1 社に決まればすぐ足し、複数あれば選んでもらう */
    fun search() {
        val query = _state.value.query.trim()
        if (query.isEmpty()) return
        run(MANUAL_SEARCH_ERROR, { searchCompanies(reader, query) }) { found ->
            when (found.size) {
                0 -> _state.value = _state.value.copy(busy = false, error = "「$query」に当てはまる上場会社が見つかりません。証券コードでも試してください")
                1 -> add(found[0])
                else -> _state.value = _state.value.copy(busy = false, found = found)
            }
        }
    }

    fun add(company: FoundCompany) =
        run(MANUAL_SAVE_ERROR, { addCompany(writer, company.code) }) {
            _state.value = _state.value.copy(busy = false, query = "", message = "${company.name}を追加しました")
            reload()
        }

    fun remove(company: ManualCompany) =
        run(MANUAL_SAVE_ERROR, { removeCompany(writer, company.code) }) {
            _state.value = _state.value.copy(busy = false, message = "${company.name}を外しました")
            reload()
        }

    private suspend fun reload() {
        val rows = io { loadManualCompanies(reader) }
        _state.value = _state.value.copy(rows = rows.getOrNull() ?: _state.value.rows)
        if (rows.isFailure) _state.value = _state.value.copy(error = MANUAL_LOAD_ERROR)
    }

    private fun <T> run(error: String, work: () -> T, done: suspend (T) -> Unit) {
        _state.value = _state.value.copy(busy = true, found = emptyList(), message = null, error = null)
        viewModelScope.launch {
            val r = io(work)
            if (r.isSuccess) done(r.getOrThrow()) else _state.value = _state.value.copy(busy = false, error = error)
        }
    }

    private suspend fun <T> io(work: () -> T): Result<T> =
        try {
            Result.success(withContext(Dispatchers.IO) { work() })
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Result.failure(e)
        }
}
