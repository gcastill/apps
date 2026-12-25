const { withAndroidManifest } = require('expo/config-plugins');

/**
 * Forces strict portrait lock on Android phones AND tablets (including Android 16 / API 36,
 * which otherwise ignores android:screenOrientation on large screens unless opted out).
 */
module.exports = function withPortraitLock(config) {
  return withAndroidManifest(config, (modConfig) => {
    const app = modConfig.modResults.manifest.application?.[0];
    if (!app) return modConfig;

    // Opt out of Android 16's forced large-screen resizability override
    app.property = app.property || [];
    const propName = 'android.window.PROPERTY_COMPAT_ALLOW_RESTRICTED_RESIZABILITY';
    const existing = app.property.find(
      (p) => p.$ && p.$['android:name'] === propName
    );
    if (existing) {
      existing.$['android:value'] = 'true';
    } else {
      app.property.push({
        $: {
          'android:name': propName,
          'android:value': 'true',
        },
      });
    }

    // Lock MainActivity strictly to portrait
    const activities = app.activity || [];
    for (const act of activities) {
      if (act.$ && act.$['android:name'] === '.MainActivity') {
        act.$['android:screenOrientation'] = 'portrait';
        act.$['android:resizeableActivity'] = 'false';
      }
    }

    return modConfig;
  });
};
