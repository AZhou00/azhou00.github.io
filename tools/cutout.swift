// Make a publication figure's white transparent, so that it sits on the page colour in every browser.
// Usage: swift tools/cutout.swift input_image/figure.png input_image/figure-clear.png
import AppKit

let args = CommandLine.arguments
let image = NSBitmapImageRep(data: try! Data(contentsOf: URL(fileURLWithPath: args[1])))!.cgImage!
let scale = min(1, 540 / Double(image.height)) // three times the height it is shown at
let width = Int(Double(image.width) * scale), height = Int(Double(image.height) * scale)
let context = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4,
    space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
let frame = CGRect(x: 0, y: 0, width: width, height: height)
context.setFillColor(.white)
context.fill(frame)
context.interpolationQuality = .high
context.draw(image, in: frame)

// Take the white out of each pixel: what is left is its colour (premultiplied) and 255 - white is its opacity.
let pixels = context.data!.bindMemory(to: UInt8.self, capacity: width * height * 4)
for i in stride(from: 0, to: width * height * 4, by: 4) {
    let white = min(pixels[i], pixels[i + 1], pixels[i + 2])
    if white >= 250 { pixels[i] = 0; pixels[i + 1] = 0; pixels[i + 2] = 0; pixels[i + 3] = 0; continue }
    for c in 0..<3 { pixels[i + c] -= white }
    pixels[i + 3] = 255 - white
}
let png = NSBitmapImageRep(cgImage: context.makeImage()!).representation(using: .png, properties: [:])!
try! png.write(to: URL(fileURLWithPath: args[2]))
