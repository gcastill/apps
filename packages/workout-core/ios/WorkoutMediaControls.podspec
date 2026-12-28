require 'json'

package = JSON.parse(File.read(File.join(__dir__, '..', 'package.json')))

Pod::Spec.new do |s|
  s.name           = 'WorkoutMediaControls'
  s.version        = package['version'] || '1.0.0'
  s.summary        = 'Native iOS volume controls for @running/workout-core'
  s.description    = 'Native iOS system media volume adjustment for @running/workout-core'
  s.license        = 'MIT'
  s.author         = 'gcastill'
  s.homepage       = 'https://github.com/gcastill/apps'
  s.platforms      = { :ios => '15.1' }
  s.swift_version  = '5.9'
  s.source         = { :git => '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks     = 'AVFoundation', 'MediaPlayer', 'UIKit'

  s.source_files = '**/*.{h,m,swift}'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
