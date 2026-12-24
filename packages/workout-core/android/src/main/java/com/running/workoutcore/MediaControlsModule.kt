package com.running.workoutcore

import android.content.Context
import android.media.AudioManager
import android.os.SystemClock
import android.view.KeyEvent
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class MediaControlsModule : Module() {
  private fun dispatchMediaKey(keyCode: Int): Boolean {
    val context = appContext.reactContext ?: return false
    val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
      ?: return false
    val eventTime = SystemClock.uptimeMillis()
    val downEvent = KeyEvent(eventTime, eventTime, KeyEvent.ACTION_DOWN, keyCode, 0)
    val upEvent = KeyEvent(eventTime, eventTime, KeyEvent.ACTION_UP, keyCode, 0)
    audioManager.dispatchMediaKeyEvent(downEvent)
    audioManager.dispatchMediaKeyEvent(upEvent)
    return true
  }

  override fun definition() = ModuleDefinition {
    Name("WorkoutMediaControls")

    Function("playPause") {
      dispatchMediaKey(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE)
    }

    Function("nextTrack") {
      dispatchMediaKey(KeyEvent.KEYCODE_MEDIA_NEXT)
    }

    Function("previousTrack") {
      dispatchMediaKey(KeyEvent.KEYCODE_MEDIA_PREVIOUS)
    }

    Function("isMusicActive") {
      val context = appContext.reactContext ?: return@Function false
      val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
        ?: return@Function false
      audioManager.isMusicActive
    }
  }
}
