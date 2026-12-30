// 화면(PDF.js)과 편집 엔진(pdf-lib)이 같은 파일에서 같은 문서를 읽었는지 확인한다(과제 2 검토 C1의 뿌리).
// pdf-lib 는 파일을 차례로 읽어 같은 번호 객체·트레일러가 여럿이면 뒤의 것을 쓰고(parse-watch.ts 머리 주석),
// PDF.js 는 교차 참조가 가리키는 것을 쓴다(xref-resolve.ts). 교차 참조가 가리키지 않는 자리에 미끼를 두면 둘이 다른 문서를
// 보고, 엔진이 다시 쓴 파일은 화면과 다르다(미끼 /Encrypt 로 엉뚱한 키로 푼 글자, 미끼 내용·카탈로그).
//
// 판정:
//  - 정의가 둘 이상인 객체 번호가 없고 트레일러도 하나뿐이면 통과(빠른 길 — 교차 참조를 풀지 않는다).
//  - 아니면 교차 참조를 끝까지 푼다. 풀지 못하면 막는다.
//  - 정의가 둘 이상인 번호마다: pdf-lib 가 고른 정의가 교차 참조가 가리키는 정의와 같은 자리여야 한다.
//    세대가 둘 이상 남았거나, 교차 참조 항목이 없거나 free 면 막는다(어느 쪽을 보는지 확정할 수 없다).
//    객체 스트림 안이면 그 객체 스트림이 교차 참조가 가리키는 정의이고 pdf-lib 가 그 안을 끝까지 읽었어야 한다
//    — 그러면 같은 번호가 머리 목록에 여러 번 있어도 둘 다 마지막 것을 쓴다(PDF.js fetchCompressed 가 자리를 고쳐 잡는다).
//  - 트레일러의 /Root·/Encrypt(암호 문서면 /ID 도)가 PDF.js 가 쓰는 트레일러와 같아야 한다.
//  - pdf-lib 가 읽지 못한 객체(PDFInvalidObject)가 있는 문서는, 트레일러에서 닿는 미정의 참조가 무효가 된 객체 스트림 안쪽을
//    가리키면 안 된다 — 두 뷰어가 빈자리를 다르게 메운다(invalid-objects.ts, 과제 2b 재검토 I2). 객체 스트림과 무관한 미정의 참조
//    (교차 참조 스트림 꼴 암호 문서에 흔한 것)는 막지 않는다(과제 2b 재재검토 I1).
//  - 닿는 무효 객체는 기본으로 막는다 — null 로 바꾸면 보이던 것이 조용히 바뀐다(invalid-visibility.ts, 과제 2b 재재검토 I2·과제 6 재검토 r3
//    6g-I2). 보이지 않는 자리(깨진 링크 주석·문서 정보·XMP·이름 목적지·구조 정보 — 책갈피는 아님)에서만 닿으면 null 로 바꿔 열고 그 개수를 알린다.
//  - 트레일러에서 닿는 스트림을 화면과 같은 바이트로 읽었다고 볼 수 없으면 막는다(assertStreamLengths — stream-trust.ts sameBytesAsPdfJs, 4단계 A 과제 16
//    A-1·수정 1): pdf-lib 는 간접 /Length 를 쓰지 않고 첫 `endstream` 낱말에서 잘라 읽는데 PDF.js 는 /Length 대로 읽는다. 정규화본(화면)과 저장은
//    pdf-lib 가 읽은 바이트를 다시 쓰므로, 열어 두면 잘린 내용이 화면과 저장에서 조용히 빠진다. 직접 /Length 가 틀렸을 뿐 두 해석기가 같은
//    바이트를 읽는 흔한 결함은 막지 않는다.
// 어긋나면 EngineError("structure-mismatch") — 바탕 문서는 보기 전용, 끼워 넣기는 거절된다.
import type { PDFDocument, PDFRef } from "@cantoo/pdf-lib";
import { PDFName, PDFRawStream } from "@cantoo/pdf-lib";
import { inspectInvalidObjects, missingInObjectStreams } from "./invalid-objects.ts";
import { visibleInvalid } from "./invalid-visibility.ts";
import { EngineError } from "./errors.ts";
import { loadPdf } from "./load.ts";
import { showObject, watchParses } from "./parse-watch.ts";
import type { ObjectLog, ParseLog } from "./parse-watch.ts";
import { resolveXref, skipBlank } from "./xref-resolve.ts";
import { sameBytesAsPdfJs } from "./stream-trust.ts";
import { reachableFromTrailer } from "./build-sweep.ts";
import type { XrefView } from "./xref-resolve.ts";

const mismatch = (detail: string) => new EngineError("structure-mismatch", `화면과 편집 엔진이 문서 구조를 다르게 읽습니다: ${detail}`);

/** pdf-lib 가 고른 번호 num 의 정의가 교차 참조의 것과 같은가 */
function samePick(bytes: Uint8Array, xref: XrefView, num: number, log: ObjectLog): boolean {
  const entry = xref.entries.get(num);
  if (entry === undefined || entry.kind === "free" || log.picks.size !== 1) return false;
  if (entry.kind === "plain") {
    const pick = log.picks.get(entry.gen);
    return pick !== undefined && pick.stream === -1 && pick.at === skipBlank(bytes, entry.at);
  }
  const pick = log.picks.get(0);
  const container = xref.entries.get(entry.stream);
  if (pick === undefined || pick.stream !== entry.stream || !pick.complete) return false;
  if (container === undefined || container.kind !== "plain" || container.gen !== 0) return false;
  return pick.at === skipBlank(bytes, container.at);
}

function sameTrailer(ours: NonNullable<ParseLog["trailer"]>, xref: XrefView): string | null {
  const theirs = (key: string) => showObject(xref.trailer.get(PDFName.of(key)));
  if (ours.Root !== theirs("Root")) return "/Root";
  if (ours.Encrypt !== theirs("Encrypt")) return "/Encrypt";
  if (ours.Encrypt !== "" && ours.ID !== theirs("ID")) return "/ID";
  return null;
}

/** 엔진이 읽은 기록(log)이 화면이 읽을 문서와 같은지 확인한다. 기록이 없거나 믿을 수 없으면 막는다 */
export function assertSameStructure(bytes: Uint8Array, log: ParseLog | undefined): void {
  if (log === undefined || log.broken || log.trailer === null) throw mismatch("편집 엔진의 읽기 과정을 확인하지 못했습니다");
  // 0 번은 늘 free 이고 pdf-lib 도 읽은 뒤 지운다
  const dups = [...log.objects].filter(([num, o]) => num !== 0 && o.count > 1);
  if (dups.length === 0 && log.trailers < 2) return;
  const xref = resolveXref(bytes);
  if (xref === null) throw mismatch(`교차 참조를 풀 수 없는데 같은 번호 객체 ${dups.length}개·트레일러 ${log.trailers}개가 있습니다`);
  for (const [num, o] of dups) {
    if (!samePick(bytes, xref, num, o)) throw mismatch(`${num}번 객체의 정의가 ${o.count}개이고 서로 다른 것을 씁니다`);
  }
  const key = sameTrailer(log.trailer, xref);
  if (key !== null) throw mismatch(`트레일러의 ${key} 가 다릅니다`);
}

/**
 * 무효 객체가 있는 문서를 연다/막는다(범위와 근거는 invalid-objects.ts·invalid-visibility.ts). 통과하면 다시 쓰기에서 null 이 될
 * 닿는 무효 객체 수(보이지 않는 자리에서만 닿는 것뿐 — droppedObjects)를 돌려준다. 막는 경우(structure-mismatch):
 *  - 트레일러에서 닿는 미정의 참조가 무효가 된 객체 스트림 안쪽에 있어야 할 객체를 가리킨다(missingInObjectStreams).
 *  - 보이지 않는 자리 밖(쪽·내용·자원·주석·/OCProperties 등)에서 무효 객체가 닿는다.
 */
export function assertNoMissingAfterInvalid(pdf: PDFDocument, bytes: Uint8Array): number {
  const report = inspectInvalidObjects(pdf);
  const missing = missingInObjectStreams(bytes, pdf, report.missing);
  if (missing.length > 0) {
    const shown = missing.slice(0, 5).map((r) => r.toString());
    throw mismatch(`편집 엔진이 읽지 못한 객체 스트림 안쪽을 문서가 씁니다 — 없는 객체 ${missing.length}개(${shown.join(", ")}${missing.length > 5 ? " …" : ""})`);
  }
  const visible = visibleInvalid(pdf, report.reachable);
  if (visible.length > 0) {
    const shown = visible.slice(0, 5).map((r) => r.toString());
    throw mismatch(`보일 수 있는 자리에서 편집 엔진이 읽지 못한 객체 ${visible.length}개(${shown.join(", ")}${visible.length > 5 ? " …" : ""})`);
  }
  return report.reachable.length;
}

/**
 * 트레일러에서 닿는 스트림(쪽의 것만이 아니라 폰트·XObject·주석 모양·XMP·첨부 파일까지) 가운데 편집 엔진이 화면(PDF.js)과 같은 바이트로
 * 읽었다고 볼 수 없는 것(stream-trust.ts sameBytesAsPdfJs)이 있으면 structure-mismatch(보기 전용). 보이지 않는 자리도 막는다 — 저장은 pdf-lib 가
 * 읽은 바이트를 그대로 다시 쓰므로(2단계 visibleInvalid 의 "보이지 않는 자리는 허용" 과 다르다). 걸리는 스트림이 하나도 없으면 닿는 범위를
 * 셈하지 않는다(흔한 문서의 빠른 길). 닿지 않는 스트림(옛 판의 찌꺼기)은 만들기 끝의 버리기가 지우므로 막지 않는다.
 */
export function assertStreamLengths(pdf: PDFDocument): void {
  const bad: PDFRef[] = [];
  for (const [ref, obj] of pdf.context.enumerateIndirectObjects()) if (obj instanceof PDFRawStream && !sameBytesAsPdfJs(obj, { parsed: true })) bad.push(ref);
  if (bad.length === 0) return;
  let reached: ReadonlySet<PDFRef>;
  try {
    reached = reachableFromTrailer(pdf).refs;
  } catch {
    reached = new Set(bad); // 훑기 한도를 넘으면 닿는지 모른다 — 닿는 것으로 본다
  }
  const shown = bad.filter((r) => reached.has(r));
  if (shown.length === 0) return;
  const listed = shown.slice(0, 5).map((r) => r.toString());
  throw mismatch(`스트림 ${shown.length}개를 편집 엔진이 화면과 다른 바이트로 읽을 수 있습니다 — /Length 와 끝(endstream)을 두 해석기가 다르게 찾을 수 있는 꼴(${listed.join(", ")}${shown.length > 5 ? " …" : ""})`);
}

/**
 * loadPdf 와 같고, 읽은 문서가 화면이 읽을 문서와 같은지(같은 번호 객체·트레일러 미끼)까지 확인한다(문서 열기 전용 — 만들기는 이미
 * 확인한 원본을 다시 읽는다). 무효 객체 판정(assertNoMissingAfterInvalid)은 open.ts 가 암호 판정 뒤에 부른다 — 암호를 잘못 읽은 문서는
 * 객체 스트림이 모두 무효가 되므로 암호 쪽 사유(undecryptable 등)가 먼저 드러나게.
 */
export async function loadCheckedPdf(bytes: Uint8Array, password: string | undefined): Promise<PDFDocument> {
  const watch = watchParses(bytes);
  let pdf: PDFDocument;
  try {
    pdf = await loadPdf(bytes, password);
  } finally {
    watch.stop();
  }
  assertSameStructure(bytes, watch.logs.find((l) => l.context === pdf.context));
  return pdf;
}
