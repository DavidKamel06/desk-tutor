// deskcam: grabs JPEG frames from the Mac's camera for the Desk Tutor tool.
//
//   deskcam <out-dir> [seconds] [interval]
//
// Opens the built-in camera (or the first camera whose name contains
// $DESK_CAMERA), lets exposure settle, then writes a frame every `interval`
// seconds (default 0.35) for up to `seconds` (default 8) to
// <out-dir>/frame-NNN.jpg and prints each path on its own line. The caller
// stops it early (SIGTERM) once it has a good frame.
// Errors: one line "error: ..." on stderr, exit 2 (no permission) or 1.
//
// Started by Claude Desktop, so macOS asks for camera access on behalf of Claude.
import AVFoundation
import CoreImage
import Foundation

let args = CommandLine.arguments
guard args.count >= 2 else {
  FileHandle.standardError.write("usage: deskcam <out-dir> [seconds] [interval]\n".data(using: .utf8)!)
  exit(1)
}
let outDir = URL(fileURLWithPath: args[1])
let seconds = args.count > 2 ? Double(args[2]) ?? 8 : 8
let interval = args.count > 3 ? Double(args[3]) ?? 0.35 : 0.35
let warmUp = 0.8  // auto exposure and white balance need a moment

func fail(_ msg: String, code: Int32 = 1) -> Never {
  FileHandle.standardError.write("error: \(msg)\n".data(using: .utf8)!)
  exit(code)
}

// Camera permission (asks the first time).
switch AVCaptureDevice.authorizationStatus(for: .video) {
case .authorized: break
case .notDetermined:
  let sem = DispatchSemaphore(value: 0)
  var granted = false
  AVCaptureDevice.requestAccess(for: .video) { ok in granted = ok; sem.signal() }
  sem.wait()
  if !granted { fail("camera access denied", code: 2) }
default:
  fail("camera access denied (System Settings > Privacy & Security > Camera)", code: 2)
}

// Pick the camera: $DESK_CAMERA by name, else the built-in one, else any.
let discovery = AVCaptureDevice.DiscoverySession(
  deviceTypes: [.builtInWideAngleCamera, .external, .continuityCamera],
  mediaType: .video, position: .unspecified)
let devices = discovery.devices
let wanted = ProcessInfo.processInfo.environment["DESK_CAMERA"]?.lowercased() ?? ""
let device =
  devices.first(where: { !wanted.isEmpty && $0.localizedName.lowercased().contains(wanted) })
  ?? devices.first(where: { $0.deviceType == .builtInWideAngleCamera })
  ?? devices.first
guard let device else { fail("no camera found") }

let session = AVCaptureSession()
session.sessionPreset = session.canSetSessionPreset(.hd1920x1080) ? .hd1920x1080 : .high
guard let input = try? AVCaptureDeviceInput(device: device), session.canAddInput(input) else {
  fail("can't open camera \(device.localizedName)")
}
session.addInput(input)

final class Grabber: NSObject, AVCaptureVideoDataOutputSampleBufferDelegate {
  let ctx = CIContext()
  let start = Date()
  var last = -1.0
  var n = 0
  func captureOutput(
    _ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer, from connection: AVCaptureConnection
  ) {
    let t = Date().timeIntervalSince(start)
    if t > warmUp + seconds { exit(0) }
    guard t >= warmUp, t - last >= interval, let px = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
    last = t
    let image = CIImage(cvPixelBuffer: px)
    guard let space = CGColorSpace(name: CGColorSpace.sRGB),
      let jpg = ctx.jpegRepresentation(
        of: image, colorSpace: space,
        options: [CIImageRepresentationOption(rawValue: kCGImageDestinationLossyCompressionQuality as String): 0.92])
    else { return }
    n += 1
    let file = outDir.appendingPathComponent(String(format: "frame-%03d.jpg", n))
    let tmp = outDir.appendingPathComponent(String(format: ".frame-%03d.tmp", n))
    do {
      try jpg.write(to: tmp)
      try FileManager.default.moveItem(at: tmp, to: file)  // atomic: never a half-written file
      print(file.path)
      fflush(stdout)
    } catch {
      fail("can't write \(file.path)")
    }
  }
}

let output = AVCaptureVideoDataOutput()
output.videoSettings = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA]
output.alwaysDiscardsLateVideoFrames = true
let grabber = Grabber()
output.setSampleBufferDelegate(grabber, queue: DispatchQueue(label: "deskcam"))
guard session.canAddOutput(output) else { fail("can't read frames from \(device.localizedName)") }
session.addOutput(output)

signal(SIGTERM) { _ in exit(0) }
session.startRunning()
// Safety net: never run longer than asked, even if no frames arrive.
DispatchQueue.main.asyncAfter(deadline: .now() + warmUp + seconds + 3) {
  fail("no frames from \(device.localizedName)")
}
dispatchMain()
