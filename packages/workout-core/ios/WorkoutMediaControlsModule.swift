import AVFoundation
import ExpoModulesCore
import MediaPlayer
import UIKit

public final class WorkoutMediaControlsModule: Module {
  private var hiddenVolumeView: MPVolumeView?
  private let volumeStep: Float = 0.10

  public func definition() -> ModuleDefinition {
    Name("WorkoutMediaControls")

    Function("volumeUp") { () -> Bool in
      return self.adjustSystemVolume(delta: self.volumeStep)
    }

    Function("volumeDown") { () -> Bool in
      return self.adjustSystemVolume(delta: -self.volumeStep)
    }
  }

  private func adjustSystemVolume(delta: Float) -> Bool {
    #if os(iOS)
    DispatchQueue.main.async { [weak self] in
      guard let self = self else { return }
      let hadVolumeView = self.hiddenVolumeView != nil
      let volumeView = self.ensureHiddenVolumeView()

      let applyChange = {
        guard let slider = self.findVolumeSlider(in: volumeView) else { return }
        let sliderVolume = slider.value
        let sessionVolume = AVAudioSession.sharedInstance().outputVolume
        // Prefer slider.value because AVAudioSession.outputVolume freezes when another app (e.g. Spotify) owns audio focus.
        // Only fall back to outputVolume on first mount if the slider hasn't synced yet.
        let baseVolume: Float
        if !hadVolumeView && sliderVolume == 0.0 && sessionVolume > 0.0 && sessionVolume <= 1.0 {
          baseVolume = sessionVolume
        } else {
          baseVolume = sliderVolume
        }
        let nextVolume = min(1.0, max(0.0, baseVolume + delta))
        slider.setValue(nextVolume, animated: false)
        slider.sendActions(for: .valueChanged)
      }

      if hadVolumeView {
        applyChange()
      } else {
        // Give UIKit a runloop tick after first attaching MPVolumeView so its internal UISlider is ready
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) {
          applyChange()
        }
      }
    }
    return true
    #else
    return false
    #endif
  }

  #if os(iOS)
  private func ensureHiddenVolumeView() -> MPVolumeView {
    if let existing = hiddenVolumeView, existing.superview != nil {
      return existing
    }

    let volumeView = hiddenVolumeView ?? MPVolumeView(frame: CGRect(x: -1000, y: -1000, width: 1, height: 1))
    volumeView.alpha = 0.01
    volumeView.isUserInteractionEnabled = false

    if let keyWindow = activeKeyWindow() {
      keyWindow.addSubview(volumeView)
    }
    hiddenVolumeView = volumeView
    return volumeView
  }

  private func activeKeyWindow() -> UIWindow? {
    for scene in UIApplication.shared.connectedScenes {
      guard let windowScene = scene as? UIWindowScene else { continue }
      if let key = windowScene.windows.first(where: { $0.isKeyWindow }) {
        return key
      }
      if let first = windowScene.windows.first {
        return first
      }
    }
    return nil
  }

  private func findVolumeSlider(in view: UIView) -> UISlider? {
    for subview in view.subviews {
      if let slider = subview as? UISlider {
        return slider
      }
      if let nested = findVolumeSlider(in: subview) {
        return nested
      }
    }
    return nil
  }
  #endif
}
