// Reads raw 8-bit gray frames (W x H) on stdin, prints "t cx cy w h conf" for the largest face per frame (Apple Vision),
// coordinates normalised 0..1 with y from the top; "t -" when no face is found.
import Foundation
import Vision
import CoreGraphics

let args = CommandLine.arguments
let W = Int(args[1])!, H = Int(args[2])!, fps = Double(args[3])!
let n = W * H
let input = FileHandle.standardInput
let gray = CGColorSpaceCreateDeviceGray()
var idx = 0
var lines: [String] = []
while true {
    var data = Data()
    while data.count < n {
        let chunk = input.readData(ofLength: n - data.count)
        if chunk.isEmpty { break }
        data.append(chunk)
    }
    if data.count < n { break }
    let img = CGImage(width: W, height: H, bitsPerComponent: 8, bitsPerPixel: 8, bytesPerRow: W, space: gray,
                      bitmapInfo: CGBitmapInfo(rawValue: 0), provider: CGDataProvider(data: data as CFData)!,
                      decode: nil, shouldInterpolate: false, intent: .defaultIntent)!
    let req = VNDetectFaceRectanglesRequest()
    try? VNImageRequestHandler(cgImage: img, options: [:]).perform([req])
    let t = Double(idx) / fps
    if let faces = req.results, let b = faces.max(by: { $0.boundingBox.width * $0.boundingBox.height < $1.boundingBox.width * $1.boundingBox.height }) {
        let r = b.boundingBox
        lines.append(String(format: "%.3f %.4f %.4f %.4f %.4f %.3f", t, r.midX, 1 - r.midY, r.width, r.height, b.confidence))
    } else {
        lines.append(String(format: "%.3f -", t))
    }
    idx += 1
    if lines.count >= 200 { print(lines.joined(separator: "\n")); lines.removeAll() }
}
if !lines.isEmpty { print(lines.joined(separator: "\n")) }
