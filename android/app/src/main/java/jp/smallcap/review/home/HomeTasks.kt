package jp.smallcap.review.home

import jp.smallcap.review.candidates.TargetCompany
import jp.smallcap.review.holdings.PlanRow
import jp.smallcap.review.holdings.RowTone
import jp.smallcap.review.holdings.holdingStatus
import jp.smallcap.review.holdings.sortByUrgency

/** 今日やることを押したときに開く所 */
sealed interface TaskTarget {
    data class Holding(val row: PlanRow) : TaskTarget

    data object Candidates : TaskTarget

    data object Notifications : TaskTarget
}

data class HomeTask(val title: String, val detail: String, val urgent: Boolean, val target: TaskTarget)

/** 今日やること（Web の buildTasks と同じ文）。売るかどうかの判断、会社の分析、通知の順に並べる */
fun buildHomeTasks(holdings: List<PlanRow>, targets: List<TargetCompany>, unread: Int): List<HomeTask> {
    val sell =
        sortByUrgency(holdings).filter { it.tone != RowTone.NORMAL }.map {
            HomeTask("${it.name}を売るか決める", holdingStatus(it) ?: "", it.tone == RowTone.RED, TaskTarget.Holding(it))
        }
    val names = targets.joinToString("、") { it.name }
    val analyze = HomeTask("候補の ${targets.size} 社を分析する", names, false, TaskTarget.Candidates)
    val read = HomeTask("通知を $unread 件読む", "まだ読んでいないお知らせ", false, TaskTarget.Notifications)
    return sell + listOfNotNull(analyze.takeIf { targets.isNotEmpty() }, read.takeIf { unread > 0 })
}
