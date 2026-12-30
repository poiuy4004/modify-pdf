// macOS 미리보기 엔진(CoreGraphics CGPDFDocument + PDFKit)으로 암호 문서를 여는지 본다 — Task 7 Step 4.
// 사용: swift spike/exp/exp27-mac-open.swift <pdf> <암호|-> <회색 그림 출력 경로|->
// 표준 출력에 JSON 한 줄. 함수 이름(CGPDFDocumentIsEncrypted, CGPDFDocumentUnlockWithPassword, CGPDFDocumentIsUnlocked,
// CGPDFDocumentGetAccessPermissions)은 MacOSX27.2.sdk 의 CoreGraphics/CGPDFDocument.h 에서 확인했다(Swift 에서는
// CGPDFDocument 의 isEncrypted / unlockWithPassword / isUnlocked / accessPermissions).
// 그림: 암호를 푼 쪽 1을 72dpi×2 배율, 8비트 회색, 흰 바탕으로 그려 날 바이트로 쓴다(폭·높이는 JSON 에).
import Foundation
import CoreGraphics
import PDFKit

let args = CommandLine.arguments
guard args.count == 4 else {
  FileHandle.standardError.write("사용: swift exp27-mac-open.swift <pdf> <암호|-> <그림|->\n".data(using: .utf8)!)
  exit(2)
}
let url = URL(fileURLWithPath: args[1])
let password: String? = args[2] == "-" ? nil : args[2]
var out: [String: Any] = [:]
func emit() {
  let data = try! JSONSerialization.data(withJSONObject: out, options: [.sortedKeys])
  print(String(data: data, encoding: .utf8)!)
}
guard let doc = CGPDFDocument(url as CFURL) else { out["error"] = "CGPDFDocument 를 만들지 못함"; emit(); exit(0) }
out["cgEncrypted"] = doc.isEncrypted
out["cgUnlockedBefore"] = doc.isUnlocked
out["cgPermissionsBefore"] = Int(doc.accessPermissions.rawValue)
if let pw = password { out["cgUnlockResult"] = doc.unlockWithPassword(pw) }
out["cgUnlockedAfter"] = doc.isUnlocked
out["cgPermissionsAfter"] = Int(doc.accessPermissions.rawValue)
out["cgAllowsPrinting"] = doc.allowsPrinting
out["cgAllowsCopying"] = doc.allowsCopying
out["cgPages"] = doc.numberOfPages

// PDFKit(미리보기 앱이 쓰는 틀)의 글자. 잠긴 문서에서는 암호를 넣어 푼 뒤 읽는다.
if let kit = PDFDocument(url: url) {
  out["kitLockedBefore"] = kit.isLocked
  if let pw = password, kit.isLocked { out["kitUnlockResult"] = kit.unlock(withPassword: pw) }
  out["kitLockedAfter"] = kit.isLocked
  out["kitText"] = kit.isLocked ? NSNull() : (kit.page(at: 0)?.string ?? NSNull())
  // 수정 1차: 여러 쪽 문서 확인용 — 쪽 수와 모든 쪽 글자
  out["kitPages"] = kit.isLocked ? NSNull() : kit.pageCount
  out["kitTextAll"] = kit.isLocked ? NSNull() : (kit.string ?? NSNull())
} else { out["kitError"] = "PDFDocument 를 만들지 못함" }

if args[3] != "-", doc.isUnlocked, let page = doc.page(at: 1) {
  let box = page.getBoxRect(.mediaBox)
  let scale: CGFloat = 2
  let w = Int((box.width * scale).rounded()), h = Int((box.height * scale).rounded())
  let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w,
                      space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue)!
  ctx.setFillColor(gray: 1, alpha: 1)
  ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))
  ctx.scaleBy(x: scale, y: scale)
  ctx.translateBy(x: -box.origin.x, y: -box.origin.y)
  ctx.drawPDFPage(page)
  let bytes = Data(bytes: ctx.data!, count: w * h)
  try! bytes.write(to: URL(fileURLWithPath: args[3]))
  out["grayWidth"] = w
  out["grayDarkPixels"] = bytes.reduce(0) { $0 + ($1 < 250 ? 1 : 0) } // 수정 1차: 빈 그림 확인용
  out["grayHeight"] = h
}
emit()
