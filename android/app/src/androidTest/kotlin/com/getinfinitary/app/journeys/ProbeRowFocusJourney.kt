package com.getinfinitary.app.journeys

import android.app.ActivityManager
import android.util.Log
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.uiautomator.By
import com.getinfinitary.kit.HomeControl
import java.net.URL
import org.junit.Test
import org.junit.runner.RunWith

/** Diagnostic only (a tmp/ branch): does a real card body that was tapped close the app as the row moves on. */
abstract class ProbeRowFocus : Journey() {
    private fun say(words: String) { Log.i("ROWPROBE", words); println("ROWPROBE|${javaClass.simpleName}|$words") }

    private fun focus(): String {
        // resumedActivity switches to the main thread itself, so it is read before this one does.
        val activity = resumedActivity()
        var name = "none"
        instrumentation.runOnMainSync { name = activity?.currentFocus?.javaClass?.simpleName ?: "none" }
        return name
    }

    private fun place(): String = runCatching { device.findObject(By.res("card-pager-count"))?.text }.getOrNull() ?: "?"

    protected fun openRow() {
        launchFresh()
        home("empty-cards")
        HomeControl.ask(URL("${control.trimEnd('/')}/big-home"), "POST", "{}", 240_000)
        join()
        requireVisible(By.res("card-pager-count"), "the row's count", 60_000)
        waitForShownBodyRevealed()
        val memory = instrumentation.targetContext.getSystemService(ActivityManager::class.java).memoryClass
        say("row ${place()} memoryClass $memory")
    }

    protected fun tapBody() {
        val row = device.findObject(By.res("card-row")).visibleBounds
        device.click(row.centerX(), row.top + row.height() / 2)
        Thread.sleep(700)
        say("tapped at ${place()} focus ${focus()}")
    }

    protected fun swipe(on: Boolean, steps: Int = 12, rest: Long = 900) {
        val row = device.findObject(By.res("card-row")).visibleBounds
        val y = row.top + row.height() / 2
        val left = row.left + row.width() / 6
        val right = row.right - row.width() / 6
        if (on) device.swipe(right, y, left, y, steps) else device.swipe(left, y, right, y, steps)
        Thread.sleep(rest)
        say("swiped ${if (on) "on" else "back"} to ${place()} focus ${focus()}")
    }

    protected fun chevron(on: Boolean) {
        val pager = requireVisible(By.res("card-pager"), "the pager").children.filter { it.isClickable && it.resourceName != "card-pager-count" }
        (if (on) pager.last() else pager.first()).click()
        Thread.sleep(1_200)
        say("pressed ${if (on) "next" else "previous"} to ${place()} focus ${focus()}")
    }
}

@RunWith(AndroidJUnit4::class)
class ProbeSwipeOn : ProbeRowFocus() {
    @Test fun probe() { openRow(); repeat(4) { tapBody(); repeat(3) { swipe(true) } } }
}

@RunWith(AndroidJUnit4::class)
class ProbeSwipeBack : ProbeRowFocus() {
    @Test fun probe() { openRow(); repeat(11) { swipe(true) }; repeat(3) { tapBody(); repeat(3) { swipe(false) } } }
}

@RunWith(AndroidJUnit4::class)
class ProbeSwipeOnAndBack : ProbeRowFocus() {
    @Test fun probe() { openRow(); repeat(3) { swipe(true) }; repeat(4) { tapBody(); repeat(2) { swipe(true) }; repeat(3) { swipe(false) } } }
}

@RunWith(AndroidJUnit4::class)
class ProbeChevrons : ProbeRowFocus() {
    @Test fun probe() { openRow(); repeat(3) { tapBody(); repeat(3) { chevron(true) } }; repeat(3) { tapBody(); repeat(3) { chevron(false) } } }
}

@RunWith(AndroidJUnit4::class)
class ProbeUntapped : ProbeRowFocus() {
    @Test fun probe() { openRow(); repeat(8) { swipe(true) }; repeat(8) { swipe(false) }; repeat(4) { chevron(true) }; repeat(4) { chevron(false) } }
}

@RunWith(AndroidJUnit4::class)
class ProbeFast : ProbeRowFocus() {
    @Test fun probe() {
        openRow()
        home("big-home-updates")
        repeat(6) { round ->
            tapBody(); repeat(4) { swipe(true, steps = 4, rest = 60L + 40 * round) }
            tapBody(); repeat(4) { swipe(false, steps = 4, rest = 60L + 40 * round) }
            tapBody(); swipe(true, steps = 4, rest = 80); swipe(false, steps = 4, rest = 80); swipe(true, steps = 4, rest = 80); swipe(true, steps = 4, rest = 80)
        }
    }
}
