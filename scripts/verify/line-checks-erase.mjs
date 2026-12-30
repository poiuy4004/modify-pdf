// 4단계 A 검증(과제 15)의 기준 3(지운 글 — 스펙 8.1-3): ⓐ 지운 코드 열의 횟수, ⓑ 닿지 않는 내용 스트림, ⓒ 양성 대조, 6.4 의 "남을 수 있는 것" 세기.
// 내용 해석은 엔진의 것을 쓰지 않고 여기서 따로 한다(찍기 명령의 문자열 피연산자만 — 이름·주석·인라인 그림·표시 내용 사전의 문자열은 세지 않는다).
import { PDFDict, PDFHexString, PDFInvalidObject, PDFName, PDFRawStream, PDFStream, PDFString, decodePDFRawStream } from "@cantoo/pdf-lib";
import { openLib } from "./object-pdf.mjs";
import { walk } from "./leak-walk.mjs";
// 트레일러에서 닿는 객체 걷기는 시험과 함께 쓰는 한 구현(과제 14 — 과제 8 검토 M3)
import { reachableRefs } from "../../src/engine/test-support/pdf-reach.ts";

const WS = new Set([0, 9, 10, 12, 13, 32]);
const DELIM = new Set([...("()<>[]{}/%")].map((c) => c.charCodeAt(0)));
const ESC = { n: 10, r: 13, t: 9, b: 8, f: 12 };

/** 괄호 문자열 하나를 읽는다(at 은 "(" 뒤). [데이터, 다음 자리] */
function literal(b, at) {
  const out = [];
  let depth = 1, i = at;
  while (i < b.length) {
    const c = b[i++];
    if (c === 0x5c) {
      const n = b[i++];
      const ch = String.fromCharCode(n);
      if (ch in ESC) out.push(ESC[ch]);
      else if (n >= 0x30 && n <= 0x37) {
        let v = n - 0x30;
        for (let k = 0; k < 2 && b[i] >= 0x30 && b[i] <= 0x37; k++) v = v * 8 + (b[i++] - 0x30);
        out.push(v & 0xff);
      } else if (n === 13) { if (b[i] === 10) i++; } else if (n !== 10) out.push(n);
      continue;
    }
    if (c === 0x28) depth++;
    if (c === 0x29 && --depth === 0) break;
    out.push(c);
  }
  return [Uint8Array.from(out), i];
}

/** 16진 문자열(at 은 "<" 뒤) */
function hexString(b, at) {
  let i = at, digits = "";
  while (i < b.length && b[i] !== 0x3e) { if (!WS.has(b[i])) digits += String.fromCharCode(b[i]); i++; }
  if (digits.length % 2) digits += "0";
  return [Uint8Array.from(digits.match(/../g) ?? [], (h) => parseInt(h, 16)), i + 1];
}

/** 내용의 찍기 명령(Tj ' " TJ)이 받은 문자열들의 풀린 데이터 목록. 인라인 그림(BI…ID…EI)의 바이트는 건너뛴다 */
export const shownStrings = (b) => shownByFont(b).map((s) => s.data);

/**
 * shownStrings 와 같되 문자열마다 그때의 폰트 자원 이름(Tf 의 이름, / 뺌 — q·Q 로 저장·복원. gs 로 고른 폰트는 따라가지 않아 앞 이름으로 남는다)을
 * 붙인다: [{ data, font }]
 */
export function shownByFont(b) {
  const out = [];
  let operands = [], array = null, i = 0, font = null;
  const saved = [];
  while (i < b.length) {
    const c = b[i];
    if (WS.has(c)) { i++; continue; }
    if (c === 0x25) { while (i < b.length && b[i] !== 10 && b[i] !== 13) i++; continue; }
    if (c === 0x28 || (c === 0x3c && b[i + 1] !== 0x3c)) {
      const [data, next] = c === 0x28 ? literal(b, i + 1) : hexString(b, i + 1);
      (array ?? operands).push(data);
      i = next;
      continue;
    }
    if (c === 0x5b) { array = []; i++; continue; }
    if (c === 0x5d) { operands.push(array ?? []); array = null; i++; continue; }
    let j = i + 1;
    while (j < b.length && !WS.has(b[j]) && !DELIM.has(b[j])) j++;
    if (c === 0x3c || c === 0x3e || c === 0x7b || c === 0x7d) j = i + (b[i + 1] === c ? 2 : 1);
    const word = String.fromCharCode(...b.subarray(i, j));
    i = j;
    if (c === 0x2f || /^[-+.\d]/.test(word) || array !== null || /^[<>{}]/.test(word)) { if (array === null) operands.push(word); continue; }
    if (word === "Tj" || word === "'" || word === "\"") { const s = operands.at(-1); if (s instanceof Uint8Array) out.push({ data: s, font }); }
    else if (word === "TJ") { const a = operands.at(-1); if (Array.isArray(a)) for (const s of a) if (s instanceof Uint8Array) out.push({ data: s, font }); }
    else if (word === "Tf" && typeof operands[0] === "string" && operands[0].startsWith("/")) font = operands[0].slice(1);
    else if (word === "q") saved.push(font);
    else if (word === "Q") font = saved.length ? saved.pop() : font;
    else if (word === "ID") { const end = inlineEnd(b, i); i = end; }
    operands = [];
  }
  return out;
}

/** 인라인 그림 데이터 끝(EI 뒤). ID 다음 공백 하나 뒤부터 공백·EI·공백(또는 끝)을 찾는다 */
function inlineEnd(b, at) {
  for (let i = at + 1; i + 1 < b.length; i++) {
    if (b[i] === 0x45 && b[i + 1] === 0x49 && WS.has(b[i - 1]) && (i + 2 >= b.length || WS.has(b[i + 2]))) return i + 2;
  }
  return b.length;
}

/** 데이터에서 run 이 겹치지 않게 나오는 횟수 */
/** data 안에서 run 이 나오는 횟수(겹치지 않게). step = 코드 바이트 수 — 코드 경계(step 의 배수 자리)에서 시작하는 것만 센다 */
export function occurrences(data, run, step = 1) {
  let n = 0;
  outer: for (let i = 0; i + run.length <= data.length; i += step) {
    for (let k = 0; k < run.length; k++) if (data[i + k] !== run[k]) continue outer;
    n++;
    i += run.length - step;
  }
  return n;
}

/** 코드 열(run)이 찍기 명령의 문자열 안에 나오는 횟수 — 표기(괄호·16진·8진 이스케이프)와 무관하게 풀린 데이터에서, 조각을 넘지 않고 센다 */
export function countCodeRuns(content, run, step = 1, font = null) {
  if (run.length === 0) return 0;
  return shownByFont(content).reduce((n, s) => n + (font === null || s.font === font ? occurrences(s.data, run, step) : 0), 0);
}

/** ⓐ 결과의 횟수 = 원본의 횟수 − 지운 횟수 */
export function checkErased(before, after, run, erasedCount, step = 1, font = null) {
  const was = countCodeRuns(before, run, step, font), now = countCodeRuns(after, run, step, font);
  return { pass: now === was - erasedCount, detail: { before: was, after: now, erased: erasedCount } };
}

/**
 * 글이 든 내용 스트림 꼴: 사전에 길이·필터 말고는 없고(폼·그림·글꼴·메타데이터·CMap 은 /Type·/Subtype·/Length1 등을 가진다) 풀린 내용에
 * 찍기 명령의 문자열이 하나 이상 있다(JavaScript 동작 스트림 등은 빠진다 — irs-fw9 에서 확인).
 * 한계(과제 15 재검토 Minor 2 — 과제 16 에서 기록): 허용한 세 열쇠 밖의 열쇠(예: 만든 도구가 붙인 사적 열쇠)를 가진 옛 내용 스트림은 이 꼴에서
 * 빠져 via:"page" 로 잡히지 않는다. 트레일러에서도 닿지 않으면 via:"trailer" 로는 잡힌다
 */
const CONTENT_KEYS = new Set(["Length", "Filter", "DecodeParms"]);
function contentLike(o) {
  if (!o.dict.keys().every((k) => CONTENT_KEYS.has(k.decodeText()))) return false;
  try {
    return shownByFont(o instanceof PDFRawStream ? decodePDFRawStream(o).decode() : o.getContents()).length > 0;
  } catch {
    return true; // 풀지 못하면 엄격하게(흔적으로) 본다
  }
}

/**
 * ⓑ 결과 파일에 닿지 않는 내용 스트림이 없다. 두 걷기를 함께 쓴다(스펙 8.1-3 "어느 쪽·묶음에서도"보다 엄격하거나 같게):
 * ① 트레일러(Root·Info·Encrypt)에서 닿지 않는 스트림(XRef·ObjStm 그릇 빼고)은 모두 남은 흔적, ② 트레일러에서는 닿아도 쪽(과 그 자원·폼·주석 —
 * leak-walk.mjs 의 walk, 쪽에서 출발)에서 닿지 않는 내용 스트림 꼴(contentLike)도 남은 흔적 — /Info·구조 트리 등 쪽 밖 경로로만 매달린 옛 내용.
 * detail.orphans = [{ ref, bytes, via: "trailer" | "page" }]
 */
export async function checkNoOrphanContent(bytes, password = null) {
  const doc = await openLib(bytes, password);
  const ctx = doc.context;
  const seen = reachableRefs(ctx);
  const fromPages = walk(ctx, doc.getPages().map((p) => p.node), new Set()).streams;
  const orphans = [];
  for (const [ref, o] of ctx.enumerateIndirectObjects()) {
    if (!(o instanceof PDFStream)) continue;
    const type = o.dict.get(PDFName.of("Type"));
    if (type === PDFName.of("XRef") || type === PDFName.of("ObjStm")) continue;
    const via = !seen.has(ref.tag) ? "trailer" : !fromPages.has(o) && contentLike(o) ? "page" : null;
    if (via) orphans.push({ ref: ref.tag, bytes: o instanceof PDFRawStream ? o.contents.length : null, via });
  }
  return { pass: orphans.length === 0, detail: { orphans } };
}

/** ⓒ 양성 대조: 결과에 옛 내용(풀린 바이트)을 아무도 가리키지 않는 간접 스트림으로 넣은 파일(암호 없이 다시 저장) */
export async function withOrphan(bytes, oldContent, password = null) {
  const doc = await openLib(bytes, password);
  doc.context.register(doc.context.flateStream(oldContent));
  // 암호 문서는 풀어 읽은 채로 암호 없이 쓴다(대조 파일은 ⓑ 검사만 받는다 — 암호 없이 연다)
  // 읽은 상호 참조 스트림(/Type /XRef — 트레일러 사전·/Encrypt 를 품는다)은 새 파일에서 보통 객체로 남아 다음 읽기를 헷갈리게 하므로 뺀다.
  // 암호 문서에서는 pdf-lib 가 그것을 풀지 못해 PDFInvalidObject 로 둔다(2.11.1 에서 확인) — 그것도 뺀다
  if (password !== null) delete doc.context.trailerInfo.Encrypt;
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    if ((obj instanceof PDFStream && obj.dict.get(PDFName.of("Type")) === PDFName.of("XRef")) || obj instanceof PDFInvalidObject) doc.context.delete(ref);
  }
  return doc.save({ useObjectStreams: false });
}

const be16 = (s) => Buffer.from([...s].flatMap((ch) => { const u = ch.charCodeAt(0); return [u >> 8, u & 0xff]; }));

/**
 * 6.4 "남을 수 있는 것"(기록만): 지운 글(needle, 두 글자 이상)이 쪽 내용 밖에서 나오는 곳 — 문서 정보·책갈피·구조 정보 등의 문자열(UTF-16BE·
 * PDFDocEncoding/UTF-8 로 푼 글), XMP 등 /Metadata 스트림. 쪽 내용 스트림·글꼴 프로그램은 보지 않는다(글꼴 안 글자 모양은 코드로만 남는다)
 */
export async function traceCount(bytes, needles, password = null) {
  const doc = await openLib(bytes, password);
  const hits = { strings: 0, metadata: 0 };
  const list = needles.filter((n) => [...n.replace(/\s/gu, "")].length >= 2);
  if (list.length === 0) return hits;
  for (const [, o] of doc.context.enumerateIndirectObjects()) {
    const dicts = o instanceof PDFDict ? [o] : o instanceof PDFStream ? [o.dict] : [];
    for (const d of dicts) for (const v of d.values()) if ((v instanceof PDFString || v instanceof PDFHexString) && list.some((n) => v.decodeText().includes(n))) hits.strings++;
    if (o instanceof PDFStream && o.dict.get(PDFName.of("Type")) === PDFName.of("Metadata")) {
      const raw = Buffer.from(o instanceof PDFRawStream ? decodePDFRawStream(o).decode() : o.getContents());
      if (list.some((n) => raw.includes(Buffer.from(n, "utf8")) || raw.includes(be16(n)))) hits.metadata++;
    }
  }
  return hits;
}
