// M3: macOS Quartz(CGPDFContext)로 시스템 글꼴 하나를 쓴 한 쪽 문서를 만든다(spike/fixtures/make-quartz-sample.swift 와 같은 방식).
// 사용: swift spike/exp4/m3-quartz-doc.swift <출력.pdf> <PostScript 이름> <줄1> [줄2 …]
import Foundation
import CoreGraphics
import CoreText

let args = CommandLine.arguments
guard args.count >= 4 else {
  FileHandle.standardError.write("사용: swift m3-quartz-doc.swift <출력.pdf> <PS 이름> <줄…>\n".data(using: .utf8)!)
  exit(2)
}
let url = URL(fileURLWithPath: args[1]) as CFURL
var box = CGRect(x: 0, y: 0, width: 595, height: 842)
guard let ctx = CGContext(url, mediaBox: &box, [kCGPDFContextCreator: "m3-quartz-doc.swift"] as CFDictionary) else { exit(1) }
let font = CTFontCreateWithName(args[2] as CFString, 12, nil)
// 요청한 이름의 얼굴이 실제로 잡혔는지 확인한다(없으면 CoreText 가 대체 글꼴을 준다).
let got = CTFontCopyPostScriptName(font) as String
guard got == args[2] else {
  FileHandle.standardError.write("글꼴 \(args[2]) 대신 \(got) 가 잡힘\n".data(using: .utf8)!)
  exit(3)
}
ctx.beginPDFPage(nil)
var y: CGFloat = 780
for text in args[3...] {
  let s = CFAttributedStringCreate(nil, text as CFString, [kCTFontAttributeName: font] as CFDictionary)!
  ctx.textPosition = CGPoint(x: 56, y: y)
  CTLineDraw(CTLineCreateWithAttributedString(s), ctx)
  y -= 24
}
ctx.endPDFPage()
ctx.closePDF()
