// macOS 엔진(CoreGraphics CGPDFDocument + PDFKit)으로 PDF 를 열어 쪽 수·쪽마다 글자와 회색 그림을 낸다.
// spike/exp/exp27-mac-open.swift 의 방식(CGPDFDocument·PDFDocument, 8비트 회색 흰 바탕, 2배율)을 따르되 여러 쪽을 그린다.
// 그림은 쪽의 /Rotate 를 반영해 보이는 방향으로 그린다(getDrawingTransform 에 rotate 0 을 주면 쪽 자신의 회전이 적용된다 —
// 함수 이름은 MacOSX SDK 의 CoreGraphics/CGPDFPage.h 에서 확인).
// 사용: mac-render <pdf> <암호|-> <출력 폴더|-> <그릴 쪽 수> [kit]
// kit 을 주면 CGContext.drawPDFPage(쪽 내용만 — 주석은 그리지 않는다) 대신 PDFKit 의 PDFPage.draw(with:to:)(미리보기 앱처럼
// 주석의 모양까지 그린다)로 그린다. 과제 1-④에서 CG 경로가 위젯 모양을 그리지 않는 것을 보고 더했다.
// 표준 출력에 JSON 한 줄: { cgPages, kitPages, texts: [쪽마다 글자], images: [{ page, width, height, file, dark }] }
import Foundation
import CoreGraphics
import PDFKit

let args = CommandLine.arguments
guard args.count == 5 || args.count == 6 else {
  FileHandle.standardError.write("사용: mac-render <pdf> <암호|-> <출력 폴더|-> <쪽 수>\n".data(using: .utf8)!)
  exit(2)
}
let url = URL(fileURLWithPath: args[1])
let password: String? = args[2] == "-" ? nil : args[2]
let outDir = args[3]
let maxPages = Int(args[4]) ?? 0
let useKit = args.count == 6 && args[5] == "kit"
var kitDoc: PDFDocument? = nil
var out: [String: Any] = [:]
func emit() {
  let data = try! JSONSerialization.data(withJSONObject: out, options: [.sortedKeys])
  print(String(data: data, encoding: .utf8)!)
}
guard let doc = CGPDFDocument(url as CFURL) else { out["error"] = "CGPDFDocument 를 만들지 못함"; emit(); exit(0) }
if let pw = password { _ = doc.unlockWithPassword(pw) }
out["cgPages"] = doc.numberOfPages
out["cgUnlocked"] = doc.isUnlocked
if let kit = PDFDocument(url: url) {
  if let pw = password, kit.isLocked { _ = kit.unlock(withPassword: pw) }
  kitDoc = kit
  out["kitPages"] = kit.isLocked ? NSNull() : kit.pageCount
  var texts: [Any] = []
  if !kit.isLocked { for i in 0..<min(kit.pageCount, maxPages) { texts.append(kit.page(at: i)?.string ?? NSNull()) } }
  out["texts"] = texts
} else { out["kitError"] = "PDFDocument 를 만들지 못함" }

var images: [Any] = []
if outDir != "-", doc.isUnlocked {
  for p in 1...max(1, min(doc.numberOfPages, maxPages)) {
    guard let page = doc.page(at: p) else { continue }
    let box = page.getBoxRect(.cropBox)
    let rot = ((page.rotationAngle % 360) + 360) % 360
    let swap = rot == 90 || rot == 270
    let scale: CGFloat = 2
    let w = Int(((swap ? box.height : box.width) * scale).rounded())
    let h = Int(((swap ? box.width : box.height) * scale).rounded())
    let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w,
                        space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue)!
    ctx.setFillColor(gray: 1, alpha: 1)
    ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))
    // getDrawingTransform 은 확대하지 않으므로 먼저 2배로 늘리고 1배 크기 사각형에 맞춘다
    ctx.scaleBy(x: scale, y: scale)
    if useKit, let kp = kitDoc?.page(at: p - 1) {
      kp.transform(ctx, for: .cropBox)
      kp.draw(with: .cropBox, to: ctx)
    } else {
      ctx.concatenate(page.getDrawingTransform(.cropBox, rect: CGRect(x: 0, y: 0, width: CGFloat(w) / scale, height: CGFloat(h) / scale), rotate: 0, preserveAspectRatio: true))
      ctx.drawPDFPage(page)
    }
    let bytes = Data(bytes: ctx.data!, count: w * h)
    let file = "\(outDir)/mac-\(p).gray"
    try! bytes.write(to: URL(fileURLWithPath: file))
    images.append(["page": p, "width": w, "height": h, "file": file, "dark": bytes.reduce(0) { $0 + ($1 < 250 ? 1 : 0) }])
  }
}
out["images"] = images
emit()
