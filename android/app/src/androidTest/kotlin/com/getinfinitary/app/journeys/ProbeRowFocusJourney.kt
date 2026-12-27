package com.getinfinitary.app.journeys

import android.app.ActivityManager
import android.util.Log
import android.view.KeyEvent
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.uiautomator.By
import com.getinfinitary.kit.HomeControl
import java.net.URL
import kotlin.concurrent.thread
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Test
import org.junit.runner.RunWith

/** Diagnostic only (a tmp/ branch): what closes the app once a card's body in the row was tapped. */
abstract class ProbeRowFocus : CardLayoutJourney() {
    protected fun say(words: String) { Log.i("ROWPROBE", "${javaClass.simpleName} $words") }

    protected fun focus(): String {
        val activity = resumedActivity()
        var name = "none"
        instrumentation.runOnMainSync { name = activity?.currentFocus?.javaClass?.simpleName ?: "none" }
        return name
    }

    protected fun open() {
        launchFresh()
        join()
        val memory = instrumentation.targetContext.getSystemService(ActivityManager::class.java).memoryClass
        say("memoryClass $memory")
    }

    protected fun raise(round: Int, count: Int = 8, lines: Int = 5): List<String> {
        val titles = home("probe-focus", body = """{"round":"${javaClass.simpleName}$round","count":$count,"lines":$lines}""").getJSONArray("titles")
        val all = (0 until titles.length()).map { titles.getString(it) }
        CardNodes.waitUntil(20_000) { place()?.endsWith(" $count") == true && title() in all }
        Thread.sleep(1_500)
        return all
    }

    /** The shown card's title. */
    protected fun title(): String? = runCatching { shownOf(device.findObjects(By.res("card-title"))) { it.visibleBounds.width() }?.text }.getOrNull()

    protected fun change(revise: List<String?> = emptyList(), close: List<String?> = emptyList(), arrive: String? = null) {
        val asked = JSONObject().put("revise", JSONArray(revise.filterNotNull())).put("close", JSONArray(close.filterNotNull())).put("arrive", arrive ?: "")
        val answer = HomeControl.ask(URL("${control.trimEnd('/')}/probe-focus-change"), "POST", asked.toString(), 30_000)
        if (answer.status != 200) say("refused ${answer.body}")
    }

    protected fun tapBody(): String {
        val row = device.findObject(By.res("card-row")).visibleBounds
        val page = shownOf(device.findObjects(body())) { it.visibleBounds.width() }?.visibleBounds
        val y = page?.let { (it.top + minOf(it.bottom, row.bottom)) / 2 } ?: (row.top + row.height() / 3)
        device.click(row.centerX(), y)
        Thread.sleep(500)
        return focus()
    }

    protected fun swipe(on: Boolean, steps: Int = 10) {
        val row = device.findObject(By.res("card-row")).visibleBounds
        val y = row.top + row.height() / 3
        val left = row.left + row.width() / 6
        val right = row.right - row.width() / 6
        if (on) device.swipe(right, y, left, y, steps) else device.swipe(left, y, right, y, steps)
    }

    protected fun chord(code: Int, alt: Boolean = false) {
        val meta = KeyEvent.META_CTRL_ON or KeyEvent.META_CTRL_LEFT_ON or KeyEvent.META_SHIFT_ON or KeyEvent.META_SHIFT_LEFT_ON
        device.pressKeyCode(code, if (alt) meta or KeyEvent.META_ALT_ON or KeyEvent.META_ALT_LEFT_ON else meta)
    }

    protected fun chevronPress(on: Boolean) = runCatching { chevron(on) }

    protected fun round(n: Int, words: String, act: () -> Unit) {
        say("round $n start $words")
        act()
        Thread.sleep(1_500)
        say("round $n stayed open at ${place()} focus ${focus()}")
    }
}

/** Standing on the row's last card, tapped, as another card leaves. */
@RunWith(AndroidJUnit4::class)
class ProbeStillLast : ProbeRowFocus() {
    @Test fun probe() {
        open()
        repeat(14) { n ->
            val all = raise(n)
            repeat(if (n % 3 == 2) 2 else 1) { chevronPress(false); Thread.sleep(1_200) }
            val held = tapBody()
            val shown = title()
            val others = all.filter { it != shown }
            val leaves = if (n % 2 == 0) others.first() else others.last()
            round(n, "at ${place()} shown $shown focus $held; $leaves leaves") { change(close = listOf(leaves)) }
        }
    }
}

/** The ordinary answer: a tap in the card's body, then a choice, and the row moves on, from its last card and its first. */
@RunWith(AndroidJUnit4::class)
class ProbeAnswer : ProbeRowFocus() {
    @Test fun probe() {
        open()
        repeat(14) { n ->
            raise(n, lines = 1)
            if (n % 3 != 2) { chevronPress(false); Thread.sleep(1_200) }
            var held = tapBody()
            val at = CardNodes.reveal(device) { CardNodes.bounds(instrumentation, "card-action-later") }
            // Scrolling may have moved focus; a choice picked in the body, as an ordinary answer does, gives it back.
            if (focus() != "CardBody") held = tapBody()
            val press = CardNodes.bounds(instrumentation, "card-action-later") ?: at
            round(n, "at ${place()} shown ${title()} focus $held then ${focus()}; Not now $press") { press?.let { device.click(it.centerX(), it.centerY()) } }
        }
    }
}

/** A tap in the last card's body, then the hardware keyboard's own New chord. */
@RunWith(AndroidJUnit4::class)
class ProbeNewChord : ProbeRowFocus() {
    @Test fun probe() {
        open()
        repeat(12) { n ->
            raise(n, count = if (n % 2 == 0) 8 else 5)
            chevronPress(false); Thread.sleep(1_200)
            val held = tapBody()
            round(n, "at ${place()} shown ${title()} focus $held; New chord") { chord(KeyEvent.KEYCODE_RIGHT_BRACKET, alt = true) }
        }
    }
}

/** A tap in the last card's body, then the hardware keyboard's next chord past the end, and back. */
@RunWith(AndroidJUnit4::class)
class ProbeRoundChord : ProbeRowFocus() {
    @Test fun probe() {
        open()
        repeat(4) { set ->
            raise(set, count = if (set % 2 == 0) 8 else 5)
            repeat(4) { n ->
                if (n == 0) { chevronPress(false); Thread.sleep(1_200) }
                val held = tapBody()
                val on = n % 2 == 0
                round(set * 10 + n, "at ${place()} shown ${title()} focus $held; chord round the end ${if (on) "on" else "back"}") { chord(if (on) KeyEvent.KEYCODE_RIGHT_BRACKET else KeyEvent.KEYCODE_LEFT_BRACKET) }
            }
        }
    }
}

/** A tap in the last card's body, then the row's own New, which turns to the first new card, six cards back. */
@RunWith(AndroidJUnit4::class)
class ProbeNewPress : ProbeRowFocus() {
    @Test fun probe() {
        open()
        repeat(6) { n ->
            raise(n, count = if (n % 2 == 0) 8 else 5)
            chevronPress(false); Thread.sleep(1_200)
            val held = tapBody()
            val press = device.findObject(By.res("card-new"))
            round(n, "at ${place()} shown ${title()} focus $held; New ${press != null}") { runCatching { press?.click() }.onFailure { say("no press $it") } }
        }
    }
}

/** A tap in the last card's body, then the chevron past the end, which goes round to the first card; then back again. */
@RunWith(AndroidJUnit4::class)
class ProbeRound : ProbeRowFocus() {
    @Test fun probe() {
        open()
        repeat(6) { set ->
            raise(set, count = if (set % 2 == 0) 8 else 5)
            repeat(4) { n ->
                if (n == 0) { chevronPress(false); Thread.sleep(1_200) }
                val held = tapBody()
                val on = n % 2 == 0
                round(set * 10 + n, "at ${place()} shown ${title()} focus $held; round the end ${if (on) "on" else "back"}") { chevronPress(on) }
            }
        }
    }
}

/** A tap in a card's body, then a pick of a far card from the count's menu. */
@RunWith(AndroidJUnit4::class)
class ProbePick : ProbeRowFocus() {
    @Test fun probe() {
        open()
        repeat(6) { set ->
            val all = raise(set)
            repeat(4) { n ->
                val held = tapBody()
                val to = if (n % 2 == 0) all[6] else all[1]
                round(set * 10 + n, "at ${place()} shown ${title()} focus $held; picked $to") {
                    device.findObject(By.res("card-pager-count"))?.click()
                    Thread.sleep(700)
                    val row = device.findObjects(By.text(to)).lastOrNull()
                    if (row == null) say("no row $to")
                    row?.click()
                }
            }
        }
    }
}

/** The tapped card is revised while the row turns to the next. */
@RunWith(AndroidJUnit4::class)
class ProbeRevisedWhileSwiping : ProbeRowFocus() {
    @Test fun probe() {
        open()
        repeat(4) { set ->
            val all = raise(set)
            repeat(7) { n ->
                val held = tapBody()
                val shown = title()
                val on = n != 6
                round(set * 10 + n, "at ${place()} shown $shown focus $held; revised ${n * 40} ms into a swipe") {
                    val sent = thread { Thread.sleep(n * 40L); change(revise = listOf(shown.takeIf { it in all })) }
                    swipe(on, steps = 6)
                    sent.join()
                }
            }
        }
    }
}

/** Tap, then two quick swipes. */
@RunWith(AndroidJUnit4::class)
class ProbeSwipeTwo : ProbeRowFocus() {
    @Test fun probe() {
        open()
        repeat(3) { set ->
            raise(set)
            repeat(10) { n ->
                val held = tapBody()
                val on = n % 6 < 3
                round(set * 10 + n, "at ${place()} shown ${title()} focus $held; two quick swipes ${if (on) "on" else "back"}") {
                    swipe(on, steps = 5); Thread.sleep(40L * (n % 5)); swipe(on, steps = 5)
                }
            }
        }
    }
}

/** One update revises the tapped card and closes another, the row at rest. */
@RunWith(AndroidJUnit4::class)
class ProbeReviseAndLeave : ProbeRowFocus() {
    @Test fun probe() {
        open()
        repeat(14) { n ->
            val all = raise(n)
            repeat(1 + n % 4) { chevronPress(true); Thread.sleep(1_200) }
            val held = tapBody()
            val shown = title()
            val others = all.filter { it != shown }
            val leaves = if (n % 3 == 2) others.take(2) else listOf(others[(n * 3) % others.size])
            round(n, "at ${place()} shown $shown focus $held; it is revised and $leaves leave") { change(revise = listOf(shown.takeIf { it in all }), close = leaves) }
        }
    }
}

/** The tapped card alone is revised, the row at rest. */
@RunWith(AndroidJUnit4::class)
class ProbeRevisedStill : ProbeRowFocus() {
    @Test fun probe() {
        open()
        repeat(2) { set ->
            val all = raise(set)
            repeat(10) { n ->
                val held = tapBody()
                val shown = title()
                round(set * 10 + n, "at ${place()} shown $shown focus $held; it is revised") { change(revise = listOf(shown.takeIf { it in all })) }
                if (n % 3 == 2) { chevronPress(true); Thread.sleep(1_200) }
            }
        }
    }
}

/** A tap in a card, a turn, and one update as it turns that revises every card and brings a new one. */
abstract class ProbeTurnUpdate(private val part: Int) : ProbeRowFocus() {
    @Test fun probe() {
        open()
        repeat(10) { set ->
            val all = raise(set, count = 5)
            repeat(5) { n ->
                val held = tapBody()
                val shown = title()
                val wait = ((set * 5 + n) * 4 + part) * 3L
                val arrow = CardNodes.bounds(instrumentation, "card-pager")
                round(set * 10 + n, "at ${place()} shown $shown focus $held; all revised and one new $wait ms from the press") {
                    val sent = thread { Thread.sleep(wait); change(revise = all, arrive = "${javaClass.simpleName}$set-$n".takeIf { n % 2 == 0 }) }
                    arrow?.let { device.click(it.right - it.width() / 8, it.centerY()) }
                    sent.join()
                }
            }
        }
    }
}

@RunWith(AndroidJUnit4::class) class ProbeTurnUpdate0 : ProbeTurnUpdate(0)
@RunWith(AndroidJUnit4::class) class ProbeTurnUpdate1 : ProbeTurnUpdate(1)
@RunWith(AndroidJUnit4::class) class ProbeTurnUpdate2 : ProbeTurnUpdate(2)
@RunWith(AndroidJUnit4::class) class ProbeTurnUpdate3 : ProbeTurnUpdate(3)

/**
 * One update lands with a turn from a tapped card. The app's main thread is held twice: while the update's frame reaches
 * the phone, then while it is read, so the finger's lift on the arrow and the update are applied one after the other.
 */
abstract class ProbeBusy(private val revisesAll: Boolean, private val arrives: Boolean) : ProbeRowFocus() {
    @Test fun probe() {
        open()
        val main = android.os.Handler(android.os.Looper.getMainLooper())
        repeat(10) { n ->
            val all = raise(n, count = 6)
            chevronPress(true)
            Thread.sleep(1_500)
            val held = tapBody()
            val shown = title()
            val liftFirst = n % 2 == 0
            val arrow = CardNodes.bounds(instrumentation, "card-pager") ?: error("no pager")
            val decor = resumedActivity()!!.window.decorView
            val at = IntArray(2)
            decor.getLocationOnScreen(at)
            val x = (arrow.left + arrow.width() / 8 - at[0]).toFloat()
            val y = (arrow.centerY() - at[1]).toFloat()
            var began = 0L
            fun touch(action: Int) {
                val event = android.view.MotionEvent.obtain(began, android.os.SystemClock.uptimeMillis(), action, x, y, 0)
                event.source = android.view.InputDevice.SOURCE_TOUCHSCREEN
                decor.dispatchTouchEvent(event)
                event.recycle()
            }
            round(n, "at ${place()} shown $shown focus $held; ${if (revisesAll) "all" else "it"} revised, ${if (arrives) "one arrives" else "another leaves"}, ${if (liftFirst) "turn first" else "update first"}") {
                instrumentation.runOnMainSync {
                    thread {
                        change(
                            revise = if (revisesAll) all else listOf(shown),
                            close = if (arrives) emptyList() else listOf(all.first { it != shown && it != all[0] && it != all[1] }),
                            arrive = "${javaClass.simpleName}$n".takeIf { arrives },
                        )
                    }.join()
                    Thread.sleep(400)
                    main.post {
                        began = android.os.SystemClock.uptimeMillis()
                        touch(android.view.MotionEvent.ACTION_DOWN)
                        Thread.sleep(300)
                        val lift = Runnable { say("lifts with focus in ${decor.findFocus()?.javaClass?.simpleName}"); touch(android.view.MotionEvent.ACTION_UP) }
                        if (liftFirst) lift.run() else main.post(lift)
                    }
                }
            }
            say("round $n row ${place()} shown ${title()}")
        }
    }
}

@RunWith(AndroidJUnit4::class) class ProbeBusyOneArrives : ProbeBusy(revisesAll = false, arrives = true)
@RunWith(AndroidJUnit4::class) class ProbeBusyOneLeaves : ProbeBusy(revisesAll = false, arrives = false)
@RunWith(AndroidJUnit4::class) class ProbeBusyAllArrives : ProbeBusy(revisesAll = true, arrives = true)
@RunWith(AndroidJUnit4::class) class ProbeBusyAllLeaves : ProbeBusy(revisesAll = true, arrives = false)
