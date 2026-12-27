package com.getinfinitary.app.journeys

import android.app.ActivityManager
import android.util.Log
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

    protected fun raise(round: Int, count: Int = 8): List<String> {
        val titles = home("probe-focus", body = """{"round":"${javaClass.simpleName}$round","count":$count}""").getJSONArray("titles")
        val all = (0 until titles.length()).map { titles.getString(it) }
        CardNodes.waitUntil(20_000) { place()?.endsWith(" $count") == true && title() in all }
        Thread.sleep(1_500)
        return all
    }

    /** The shown card's title. */
    protected fun title(): String? = runCatching { shownOf(device.findObjects(By.res("card-title"))) { it.visibleBounds.width() }?.text }.getOrNull()

    protected fun change(revise: List<String?> = emptyList(), close: List<String?> = emptyList()) {
        val asked = JSONObject().put("revise", JSONArray(revise.filterNotNull())).put("close", JSONArray(close.filterNotNull()))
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

/** The ordinary answer: a pick in the card's body, then a choice, and the row moves on. */
@RunWith(AndroidJUnit4::class)
class ProbeAnswer : ProbeRowFocus() {
    @Test fun probe() {
        open()
        repeat(4) { set ->
            raise(set)
            repeat(6) { n ->
                val held = tapBody()
                val before = place()
                val press = device.findObject(By.res("card-action-later"))
                round(set * 10 + n, "at $before shown ${title()} focus $held; Not now ${press != null}") { runCatching { press?.click() } }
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
