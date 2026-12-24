package com.running.workoutcore

import android.service.notification.NotificationListenerService

/**
 * Minimal NotificationListenerService required by Android's MediaSessionManager
 * so the workout apps can read the active song title & artist from Spotify,
 * YouTube Music, podcasts, etc.
 */
class WorkoutMediaListenerService : NotificationListenerService()
