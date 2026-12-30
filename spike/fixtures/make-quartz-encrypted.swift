// macOS Quartz(CGPDFContext)로 암호를 건 PDF 한 장을 만든다 — Task 7 대상 (a).
// 사용: swift spike/fixtures/make-quartz-encrypted.swift <출력.pdf> <열기 암호|-> <권한 암호|-> <키 길이 비트|-> <권한 수|->
//   열기 암호 '-' = 지정하지 않음(헤더: 빈 문자열이 열기 암호가 됨).
//   키 길이 '-' = 지정하지 않음. 값은 40~128 사이 8의 배수(헤더 설명). 헤더는 지정하지 않으면 40비트라고 하지만, 이 PC
//   (macOS 27.2)에서 본 결과는: 지정 안 함 또는 128 → AES-128(V4 R4 AESV2), 40·56·64·96 → RC4(V2 R3, Length=키 길이).
//   (Task 7 1차 보고서는 키 길이 40 을 준 줄 알고 '-' 를 줘서 '40 도 AES-128'이라고 잘못 적었다 — 검토에서 바로잡음.)
//   권한 수 '-' = 지정하지 않음. 값은 CGPDFAccessPermissions 비트를 OR 한 수(kCGPDFContextAccessPermissions, macOS 10.13+).
// 키 이름(kCGPDFContextUserPassword, kCGPDFContextOwnerPassword, kCGPDFContextEncryptionKeyLength,
// kCGPDFContextAccessPermissions)은 MacOSX27.2.sdk 의 CoreGraphics/CGPDFContext.h 에서 확인했다.
// 글자는 라틴·숫자만 쓴다: Task 4 에서 Quartz 의 한글 CID 글꼴에 ToUnicode 가 없어 pdftotext 기준을 만들 수 없음을 봤다.
import Foundation
import CoreGraphics
import CoreText

let args = CommandLine.arguments
guard args.count == 6 else {
  FileHandle.standardError.write("사용: swift make-quartz-encrypted.swift <출력.pdf> <열기암호|-> <권한암호> <키길이|-> <권한수|->\n".data(using: .utf8)!)
  exit(2)
}
var info: [CFString: Any] = [kCGPDFContextCreator: "make-quartz-encrypted.swift"]
// 권한 암호 '-' = 암호화하지 않음(헤더: 권한 암호가 없으면 암호화하지 않는다). 기준 글자용 쌍둥이 문서에 쓴다.
if args[3] != "-" { info[kCGPDFContextOwnerPassword] = args[3] }
if args[2] != "-" { info[kCGPDFContextUserPassword] = args[2] }
if args[4] != "-" { info[kCGPDFContextEncryptionKeyLength] = NSNumber(value: Int(args[4])!) }
if args[5] != "-" { info[kCGPDFContextAccessPermissions] = NSNumber(value: UInt32(args[5])!) }

let url = URL(fileURLWithPath: args[1]) as CFURL
var box = CGRect(x: 0, y: 0, width: 595, height: 842) // A4
guard let ctx = CGContext(url, mediaBox: &box, info as CFDictionary) else {
  FileHandle.standardError.write("PDF 문맥을 만들지 못함\n".data(using: .utf8)!)
  exit(1)
}
let lines: [(String, String, CGFloat)] = [
  ("Helvetica-Bold", "Quartz encryption sample 2026", 20),
  ("Times-Roman", "The quick brown fox jumps over the lazy dog 0123456789.", 12),
  ("Helvetica", "Contract amount 1,250,000 KRW due 2026-12-31.", 12),
]
ctx.beginPDFPage(nil)
var y: CGFloat = 780
for (fontName, text, size) in lines {
  let font = CTFontCreateWithName(fontName as CFString, size, nil)
  let s = CFAttributedStringCreate(nil, text as CFString, [kCTFontAttributeName: font] as CFDictionary)!
  ctx.textPosition = CGPoint(x: 56, y: y)
  CTLineDraw(CTLineCreateWithAttributedString(s), ctx)
  y -= size * 2
}
ctx.endPDFPage()
ctx.closePDF()
