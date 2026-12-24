package com.running.workoutcore

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaMetadata
import android.media.session.MediaController
import android.media.session.MediaSessionManager
import android.media.session.PlaybackState
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.provider.Settings
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.view.KeyEvent
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.Locale
import java.util.UUID

class MediaControlsModule : Module() {
  private val ttsLock = Any()
  private var tts: TextToSpeech? = null
  private var ttsReady = false
  private var ttsInitializing = false
  private var pendingSpeech: Pair<String, Float>? = null
  private var currentFocusRequest: AudioFocusRequest? = null

  private val speechAudioAttributes: AudioAttributes by lazy {
    AudioAttributes.Builder()
      .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
      .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
      .build()
  }

  private fun requestDuckFocus(context: Context) {
    val am = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
        .setAudioAttributes(speechAudioAttributes)
        .setAcceptsDelayedFocusGain(false)
        .build()
      currentFocusRequest = req
      am.requestAudioFocus(req)
    } else {
      @Suppress("DEPRECATION")
      am.requestAudioFocus(
        null,
        AudioManager.STREAM_MUSIC,
        AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK
      )
    }
  }

  private fun abandonDuckFocus(context: Context) {
    val am = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      currentFocusRequest?.let { am.abandonAudioFocusRequest(it) }
      currentFocusRequest = null
    } else {
      @Suppress("DEPRECATION")
      am.abandonAudioFocus(null)
    }
  }

  private fun initTtsLocked(appCtx: Context) {
    if (ttsInitializing) return
    ttsInitializing = true
    ttsReady = false
    try {
      tts?.shutdown()
    } catch (_: Exception) {}
    tts = null

    var created: TextToSpeech? = null
    created = TextToSpeech(appCtx) { status ->
      synchronized(ttsLock) {
        ttsInitializing = false
        if (status == TextToSpeech.SUCCESS && created != null) {
          tts = created
          ttsReady = true
          try {
            created?.setAudioAttributes(speechAudioAttributes)
            val avail = created?.isLanguageAvailable(Locale.US) ?: TextToSpeech.LANG_NOT_SUPPORTED
            created?.language = if (
              avail != TextToSpeech.LANG_MISSING_DATA &&
              avail != TextToSpeech.LANG_NOT_SUPPORTED
            ) {
              Locale.US
            } else {
              Locale.getDefault()
            }
            created?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
              override fun onStart(utteranceId: String?) {}
              override fun onDone(utteranceId: String?) {
                abandonDuckFocus(appCtx)
              }
              @Deprecated("Deprecated in Java")
              override fun onError(utteranceId: String?) {
                abandonDuckFocus(appCtx)
              }
              override fun onError(utteranceId: String?, errorCode: Int) {
                abandonDuckFocus(appCtx)
              }
              override fun onStop(utteranceId: String?, interrupted: Boolean) {
                abandonDuckFocus(appCtx)
              }
            })
          } catch (_: Exception) {}

          val queued = pendingSpeech
          pendingSpeech = null
          if (queued != null) {
            speakNowLocked(appCtx, queued.first, queued.second)
          }
        } else {
          tts = null
          ttsReady = false
          pendingSpeech = null
          abandonDuckFocus(appCtx)
        }
      }
    }
  }

  private fun speakNowLocked(appCtx: Context, text: String, rate: Float): Boolean {
    val engine = tts ?: return false
    requestDuckFocus(appCtx)
    try {
      engine.setAudioAttributes(speechAudioAttributes)
      engine.setSpeechRate(rate.coerceIn(0.5f, 2.0f))
      engine.setPitch(1.0f)
      val params = Bundle().apply {
        putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, 1.0f)
      }
      val result = engine.speak(
        text,
        TextToSpeech.QUEUE_FLUSH,
        params,
        "coach_${UUID.randomUUID()}"
      )
      if (result == TextToSpeech.ERROR) {
        abandonDuckFocus(appCtx)
        return false
      }
      return true
    } catch (_: Exception) {
      abandonDuckFocus(appCtx)
      return false
    }
  }

  private fun speakTextNative(text: String, rate: Float): Boolean {
    val appCtx = appContext.reactContext?.applicationContext ?: return false
    synchronized(ttsLock) {
      if (ttsReady && tts != null) {
        if (speakNowLocked(appCtx, text, rate)) {
          return true
        }
        // Engine died or disconnected: queue and re-initialize automatically
        pendingSpeech = Pair(text, rate)
        initTtsLocked(appCtx)
        return true
      }
      pendingSpeech = Pair(text, rate)
      initTtsLocked(appCtx)
      return true
    }
  }

  private fun stopSpeechNative(): Boolean {
    val appCtx = appContext.reactContext?.applicationContext
    synchronized(ttsLock) {
      pendingSpeech = null
      try {
        tts?.stop()
      } catch (_: Exception) {}
      if (appCtx != null) abandonDuckFocus(appCtx)
    }
    return true
  }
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

    Function("speak") { text: String, rate: Double? ->
      speakTextNative(text, (rate ?: 0.98).toFloat())
    }

    Function("stopSpeech") {
      stopSpeechNative()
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
