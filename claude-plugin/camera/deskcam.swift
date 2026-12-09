// deskcam: grabs JPEG frames from the Mac's camera for the Desk Tutor tool.
//
//   deskcam <out-dir> [seconds] [interval]
//
// Opens the built-in camera (or the first camera whose name contains
// $DESK_CAMERA), lets exposure settle, then writes a frame every `interval`
// seconds (default 0.35) for up to `seconds` (default 8) to
// <out-dir>/frame-NNN.jpg and prints each path on its own line. The caller
// stops it early (SIGTERM) once it has a good frame.
//
// Preview: unless $DESK_PREVIEW=0, a small always-on-top window shows the camera
// (mirrored, like a selfie) so the student can see whether the notebook is in
// frame. The caller steers it by writing lines to our stdin:
//   <level>\t<x,y;x,y;x,y;x,y or empty>\t<text>
// level = none | adjust | hold | done; the quad is the page outline (0-1, raw frame).
// Errors: one line "error: ..." on stderr, exit 2 (no permission) or 1.
//
// Started by Claude Desktop, so macOS asks for camera access on behalf of Claude.
import AppKit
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

// ---- Live preview window ----------------------------------------------------

final class PreviewWindow {
  let panel: NSPanel
  let label = NSTextField(labelWithString: "Looking for your notebook…")
  let bar = NSView()
  let outline = CAShapeLayer()
  let size = NSSize(width: 480, height: 270)  // 16:9, so overlay maps exactly onto the video
  let barHeight: CGFloat = 52

  init(session: AVCaptureSession) {
    panel = NSPanel(
      contentRect: NSRect(x: 0, y: 0, width: size.width, height: size.height + barHeight),
      styleMask: [.titled, .nonactivatingPanel, .utilityWindow], backing: .buffered, defer: false)
    panel.title = "Desk Tutor camera"
    panel.level = .floating
    panel.isReleasedWhenClosed = false
    panel.hidesOnDeactivate = false
    let content = NSView(frame: panel.contentRect(forFrameRect: panel.frame))
    panel.contentView = content

    let video = NSView(frame: NSRect(x: 0, y: barHeight, width: size.width, height: size.height))
    video.wantsLayer = true
    let preview = AVCaptureVideoPreviewLayer(session: session)
    preview.frame = video.bounds
    preview.videoGravity = .resizeAspect
    if let c = preview.connection, c.isVideoMirroringSupported {
      c.automaticallyAdjustsVideoMirroring = false
      c.isVideoMirrored = true
    }
    video.layer?.addSublayer(preview)
    outline.frame = video.bounds
    outline.fillColor = NSColor.systemGreen.withAlphaComponent(0.12).cgColor
    outline.strokeColor = NSColor.systemGreen.cgColor
    outline.lineWidth = 4
    outline.lineJoin = .round
    video.layer?.addSublayer(outline)
    content.addSubview(video)

    bar.frame = NSRect(x: 0, y: 0, width: size.width, height: barHeight)
    bar.wantsLayer = true
    label.font = .systemFont(ofSize: 24, weight: .bold)
    label.textColor = .white
    label.alignment = .center
    label.frame = NSRect(x: 8, y: (barHeight - 30) / 2, width: size.width - 16, height: 30)
    bar.addSubview(label)
    content.addSubview(bar)

    if let screen = NSScreen.main {  // top right, out of the way of the chat
      let f = screen.visibleFrame
      panel.setFrameOrigin(NSPoint(x: f.maxX - panel.frame.width - 24, y: f.maxY - panel.frame.height - 24))
    }
    show(level: "none", quad: [], text: "Looking for your notebook…")
    panel.orderFrontRegardless()
  }

  func show(level: String, quad: [CGPoint], text: String) {
    let color: NSColor
    switch level {
    case "done": color = .systemGreen
    case "hold": color = .systemTeal
    case "adjust": color = .systemOrange
    default: color = .systemGray
    }
    bar.layer?.backgroundColor = color.withAlphaComponent(0.95).cgColor
    outline.strokeColor = color.cgColor
    outline.fillColor = color.withAlphaComponent(0.12).cgColor
    label.stringValue = text
    let path = CGMutablePath()
    for (i, p) in quad.enumerated() {
      // Mirrored preview: x flips; layer y points up, image y points down.
      let pt = CGPoint(x: (1 - p.x) * size.width, y: (1 - p.y) * size.height)
      if i == 0 { path.move(to: pt) } else { path.addLine(to: pt) }
    }
    if quad.count == 4 { path.closeSubpath() }
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    outline.path = path
    CATransaction.commit()
  }
}

var previewWindow: PreviewWindow?

func handle(line: String) {
  let parts = line.split(separator: "\t", maxSplits: 2, omittingEmptySubsequences: false).map(String.init)
  guard parts.count == 3 else { return }
  let quad: [CGPoint] = parts[1].split(separator: ";").compactMap { pair in
    let xy = pair.split(separator: ",").compactMap { Double($0) }
    return xy.count == 2 ? CGPoint(x: xy[0], y: xy[1]) : nil
  }
  previewWindow?.show(level: parts[0], quad: quad, text: parts[2])
}

signal(SIGTERM) { _ in exit(0) }
let showPreview = ProcessInfo.processInfo.environment["DESK_PREVIEW"] != "0"
if showPreview {
  let app = NSApplication.shared
  app.setActivationPolicy(.accessory)
  previewWindow = PreviewWindow(session: session)
  Thread.detachNewThread {
    while let line = readLine() { DispatchQueue.main.async { handle(line: line) } }
  }
}
session.startRunning()
// Safety net: never run longer than asked, even if no frames arrive.
DispatchQueue.main.asyncAfter(deadline: .now() + warmUp + seconds + 3) {
  fail("no frames from \(device.localizedName)")
}
if showPreview { NSApplication.shared.run() } else { dispatchMain() }
