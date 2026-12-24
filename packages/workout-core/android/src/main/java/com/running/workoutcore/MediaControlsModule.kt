package com.running.workoutcore

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.media.AudioManager
import android.media.MediaMetadata
import android.media.session.MediaController
import android.media.session.MediaSessionManager
import android.media.session.PlaybackState
import android.os.SystemClock
import android.provider.Settings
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

  private fun adjustMusicVolume(direction: Int): Boolean {
    val context = appContext.reactContext ?: return false
    val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
      ?: return false
    audioManager.adjustStreamVolume(
      AudioManager.STREAM_MUSIC,
      direction,
      AudioManager.FLAG_SHOW_UI
    )
    return true
  }

  private fun checkNotificationAccess(): Boolean {
    val context = appContext.reactContext ?: return false
    val enabled = Settings.Secure.getString(
      context.contentResolver,
      "enabled_notification_listeners"
    ) ?: return false
    return enabled.contains(context.packageName)
  }

  private fun readNowPlaying(): Map<String, Any?>? {
    val context = appContext.reactContext ?: return null
    if (!checkNotificationAccess()) return null
    return try {
      val msm = context.getSystemService(Context.MEDIA_SESSION_SERVICE) as? MediaSessionManager
        ?: return null
      val component = ComponentName(context, WorkoutMediaListenerService::class.java)
      val controllers: List<MediaController> = msm.getActiveSessions(component)
      if (controllers.isEmpty()) return null

      // Prefer a currently playing controller, otherwise the first controller with a title
      val picked = controllers.firstOrNull { ctrl ->
        ctrl.playbackState?.state == PlaybackState.STATE_PLAYING &&
          !ctrl.metadata?.getString(MediaMetadata.METADATA_KEY_TITLE).isNullOrBlank()
      } ?: controllers.firstOrNull { ctrl ->
        !ctrl.metadata?.getString(MediaMetadata.METADATA_KEY_TITLE).isNullOrBlank()
      } ?: return null

      val meta = picked.metadata
      val title = meta?.getString(MediaMetadata.METADATA_KEY_TITLE)?.trim()
      if (title.isNullOrEmpty()) return null
      val artist = (meta.getString(MediaMetadata.METADATA_KEY_ARTIST)
        ?: meta.getString(MediaMetadata.METADATA_KEY_ALBUM_ARTIST)
        ?: "").trim()
      val isPlaying = picked.playbackState?.state == PlaybackState.STATE_PLAYING
      val packageName = picked.packageName ?: ""

      mapOf(
        "title" to title,
        "artist" to artist,
        "isPlaying" to isPlaying,
        "packageName" to packageName
      )
    } catch (_: SecurityException) {
      null
    } catch (_: Exception) {
      null
    }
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

    Function("volumeUp") {
      adjustMusicVolume(AudioManager.ADJUST_RAISE)
    }

    Function("volumeDown") {
      adjustMusicVolume(AudioManager.ADJUST_LOWER)
    }

    Function("isMusicActive") {
      val context = appContext.reactContext ?: return@Function false
      val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
        ?: return@Function false
      audioManager.isMusicActive
    }

    Function("hasNotificationAccess") {
      checkNotificationAccess()
    }

    Function("openNotificationAccessSettings") {
      val context = appContext.reactContext ?: return@Function false
      try {
        val intent = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
        true
      } catch (_: Exception) {
        false
      }
    }

    Function("getNowPlaying") {
      readNowPlaying()
    }

    Function("openMediaApp") { preferredPackage: String? ->
      val context = appContext.reactContext ?: return@Function false
      val pm = context.packageManager
      val candidates = listOfNotNull(
        preferredPackage?.takeIf { it.isNotBlank() },
        "com.spotify.music"
      )
      for (pkg in candidates) {
        val intent = pm.getLaunchIntentForPackage(pkg)
        if (intent != null) {
          intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          context.startActivity(intent)
          return@Function true
        }
      }
      false
    }
  }
}
