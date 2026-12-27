// Films the main display evenly. `screencapture -v` takes every picture that macOS draws, sixty in a second, and on the three small processors of
// a Mac of GitHub it does not keep up with that: then the pointer stands still for a tenth of a second.
//
// camera FILE SECONDS PICTURES-IN-A-SECOND
import AVFoundation
import CoreGraphics
import ScreenCaptureKit

guard ProcessInfo.processInfo.environment["GITHUB_ACTIONS"] != nil else { fatalError("Only on a Mac that nobody uses.") }
setvbuf(stdout, nil, _IOLBF, 0)
let words = CommandLine.arguments
guard words.count == 4, let seconds = Double(words[2]), let rate = Int32(words[3]) else { fatalError("camera FILE SECONDS PICTURES-IN-A-SECOND") }

final class Heard: NSObject, SCRecordingOutputDelegate, SCStreamDelegate {
    func recordingOutputDidStartRecording(_: SCRecordingOutput) { print("films") }
    func recordingOutput(_: SCRecordingOutput, didFailWithError error: Error) { print("no film: \(error)") }
    func recordingOutputDidFinishRecording(_: SCRecordingOutput) { print("filmed") }
    func stream(_: SCStream, didStopWithError error: Error) { print("stopped: \(error)") }
}

func film() async throws {
    let heard = Heard()
    let all = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
    guard let display = all.displays.first(where: { $0.displayID == CGMainDisplayID() }), let mode = CGDisplayCopyDisplayMode(display.displayID) else { fatalError("no display") }
    let looks = SCStreamConfiguration()
    (looks.width, looks.height) = (mode.pixelWidth, mode.pixelHeight)
    looks.minimumFrameInterval = CMTime(value: 1, timescale: rate)
    looks.pixelFormat = kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange
    looks.colorSpaceName = CGColorSpace.sRGB
    looks.showsCursor = true
    looks.queueDepth = 8
    let stream = SCStream(filter: SCContentFilter(display: display, excludingWindows: []), configuration: looks, delegate: heard)
    let file = SCRecordingOutputConfiguration()
    file.outputURL = URL(fileURLWithPath: words[1])
    file.outputFileType = .mov
    file.videoCodecType = .h264
    try stream.addRecordingOutput(SCRecordingOutput(configuration: file, delegate: heard))
    try await stream.startCapture()
    try await Task.sleep(for: .seconds(seconds))
    try await stream.stopCapture()
    try await Task.sleep(for: .seconds(1))
}

// macOS may ask somebody whether this may see the screen, and nobody is there.
DispatchQueue.global().asyncAfter(deadline: .now() + seconds + 8) { print("no film: nobody has let it near the screen"); exit(1) }
do {
    try await film()
} catch {
    print("no film: \(error)")
    exit(1)
}
