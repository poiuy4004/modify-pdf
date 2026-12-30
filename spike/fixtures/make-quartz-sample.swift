// macOS Quartz(CGPDFContext)로 한국어 문서 한 장을 만든다 — Task 4 표본의 "이 PC 에서 만든 Quartz PDF".
// 사용: swift spike/fixtures/make-quartz-sample.swift <출력 경로>
import Foundation
import CoreGraphics
import CoreText

let args = CommandLine.arguments
guard args.count == 2 else {
  FileHandle.standardError.write("사용: swift make-quartz-sample.swift <출력.pdf>\n".data(using: .utf8)!)
  exit(2)
}
let url = URL(fileURLWithPath: args[1]) as CFURL
var box = CGRect(x: 0, y: 0, width: 595, height: 842) // A4
guard let ctx = CGContext(url, mediaBox: &box, [kCGPDFContextCreator: "make-quartz-sample.swift"] as CFDictionary) else {
  FileHandle.standardError.write("PDF 문맥을 만들지 못함\n".data(using: .utf8)!)
  exit(1)
}

// 이 Mac 에 기본으로 있는 한글 글꼴(Apple SD Gothic Neo)과 라틴 글꼴(Times)로 몇 줄을 쓴다.
let lines: [(String, String, CGFloat)] = [
  ("AppleSDGothicNeo-Bold", "공개 문서 조사용 Quartz 표본", 20),
  ("AppleSDGothicNeo-Regular", "이 문서는 macOS 의 Quartz PDFContext 로 만들었습니다.", 12),
  ("AppleSDGothicNeo-Regular", "한글과 English 가 섞인 줄: 2026년 12월 3일, 쪽 1/1.", 12),
  ("Times-Roman", "The quick brown fox jumps over the lazy dog. AV WA To.", 12),
]

ctx.beginPDFPage(nil)
var y: CGFloat = 780
for (fontName, text, size) in lines {
  let font = CTFontCreateWithName(fontName as CFString, size, nil)
  let attr = [kCTFontAttributeName: font] as CFDictionary
  let s = CFAttributedStringCreate(nil, text as CFString, attr)!
  let line = CTLineCreateWithAttributedString(s)
  ctx.textPosition = CGPoint(x: 56, y: y)
  CTLineDraw(line, ctx)
  y -= size * 2
}
ctx.endPDFPage()
ctx.closePDF()
