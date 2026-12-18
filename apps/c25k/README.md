# Couch to 5K (iOS & Android)

A cross-platform React Native + Expo Couch to 5K app with the full 9-week (27-workout) interval schedule, spoken voice coach, transition chimes, haptics, and local progress persistence.

## Run on Your Phone Right Away (Expo Go)

1. Install **Expo Go** on your phone:
   - iOS: App Store → *Expo Go*
   - Android: Google Play → *Expo Go*
2. Start the dev server from `c25k-app/`:
   ```bash
   cd c25k-app
   npm start
   ```
3. Scan the QR code:
   - **iPhone**: Open the native Camera app and scan the QR code.
   - **Android**: Open the Expo Go app and tap *Scan QR code*.

> Tip: If your phone and Mac are on different Wi-Fi networks, run `npx expo start --tunnel`.

## Build Standalone Apps (Android APK & iOS)

This project includes `eas.json` ready for [EAS Build](https://docs.expo.dev/build/introduction/):

```bash
npm install -g eas-cli
eas login

# Installable Android APK (no Play Store required)
eas build --platform android --profile preview

# iOS build (requires an Apple Developer account for physical device / TestFlight)
eas build --platform ios --profile preview
```

Or run locally with Xcode / Android Studio installed:
```bash
npx expo run:ios
npx expo run:android
```
