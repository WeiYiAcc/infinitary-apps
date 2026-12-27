package com.getinfinitary.app

import android.view.KeyEvent
import android.view.inputmethod.InputConnection
import android.view.inputmethod.InputConnectionWrapper
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.platform.InterceptPlatformTextInput
import androidx.compose.ui.platform.PlatformTextInputMethodRequest
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.TextFieldValue

object KeysTrace {
    @Volatile var plain = false
    val calls = java.util.concurrent.CopyOnWriteArrayList<String>()
    fun log(line: String) { calls += "${android.os.SystemClock.uptimeMillis() % 1_000_000} $line" }
}

fun Modifier.keysTraced(): Modifier = onPreviewKeyEvent { KeysTrace.log("fieldkey ${it.nativeKeyEvent.action} ${it.nativeKeyEvent.keyCode}"); false }

private class Traced(real: InputConnection) : InputConnectionWrapper(real, true) {
    private fun <T> say(line: String, answer: T): T { KeysTrace.log("$line -> $answer"); return answer }
    override fun commitText(text: CharSequence, at: Int) = say("commit $text", super.commitText(text, at))
    override fun setComposingText(text: CharSequence, at: Int) = say("compose $text", super.setComposingText(text, at))
    override fun finishComposingText() = say("finish", super.finishComposingText())
    override fun setComposingRegion(start: Int, end: Int) = say("region $start $end", super.setComposingRegion(start, end))
    override fun deleteSurroundingText(before: Int, after: Int) = say("delete $before $after", super.deleteSurroundingText(before, after))
    override fun sendKeyEvent(event: KeyEvent) = say("key ${event.action} ${event.keyCode}", super.sendKeyEvent(event))
    override fun beginBatchEdit() = say("begin", super.beginBatchEdit())
    override fun endBatchEdit() = say("end", super.endBatchEdit())
    override fun closeConnection() { KeysTrace.log("closed"); super.closeConnection() }
}

@OptIn(ExperimentalComposeUiApi::class)
@Composable
fun KeysTraced(content: @Composable () -> Unit) = InterceptPlatformTextInput({ request, next ->
    KeysTrace.log("session")
    next.startInputMethod(object : PlatformTextInputMethodRequest {
        override fun createInputConnection(outAttributes: android.view.inputmethod.EditorInfo): InputConnection {
            KeysTrace.log("connected")
            return Traced(request.createInputConnection(outAttributes))
        }
    })
}, content)

@Composable
fun PlainAddress(address: String, onValue: (String) -> Unit, keyboard: KeyboardOptions, done: () -> Unit, modifier: Modifier) {
    var held by remember { mutableStateOf(TextFieldValue(address, TextRange(0, address.length))) }
    BasicTextField(held, { held = it; onValue(it.text) }, modifier.testTag("browser-address").keysTraced(), singleLine = true, keyboardOptions = keyboard, keyboardActions = KeyboardActions(onAny = { done() }))
}
