// 3단계 검증(과제 19, 스펙 7.1)의 검사 함수. 그림은 { width, height, channels, data } 꼴(verify/raster.mjs 와 같다 — PDF.js 는 RGBA,
// poppler 는 RGB). 결과 판정(PASS/FAIL)과 자식 프로세스의 흐름은 object-child.mjs 가 맡고, 여기는 비교·찾기만 한다.
import { createHash } from "node:crypto";
import { PDFRawStream, decodePDFRawStream } from "@cantoo/pdf-lib";
import { applyMatrix, pageSpaceToPdf, pageViewMatrix } from "../../src/core/coords.ts";
import { arrowHead } from "../../src/core/arrow.ts";
import { noteIconBox, objectBounds } from "../../src/core/object-geometry.ts";
import { lockPassword, openLib } from "./object-pdf.mjs";
import { appearsAnywhereMany } from "../../src/engine/test-support/leak-search.ts";
import { grow } from "./box-util.mjs";

const inside = (boxes, x, y) => boxes.some(([x0, y0, x1, y1]) => x >= x0 && x <= x1 && y >= y0 && y <= y1);

/**
 * 두 그림의 다른 화소 수와 바깥 상자. skip 의 화소 상자([x0,y0,x1,y1], 양 끝 포함) 안은 세지 않는다. 채널 하나라도 다르면 다른 화소(문턱 없음).
 * max 는 센 화소들의 채널 차 최대(0~255 — 4단계 B 기준 1 B 의 보조 기록). 크기나 채널 수가 다르면 sizeMismatch
 */
export function diffOutside(a, b, skip = []) {
  if (a.width !== b.width || a.height !== b.height || a.channels !== b.channels) return { same: false, sizeMismatch: true, count: -1, bbox: null, max: -1 };
  const { width, channels } = a;
  let count = 0, max = 0;
  let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
  for (let i = 0, px = 0; i < a.data.length; i += channels, px++) {
    let diff = 0;
    for (let k = 0; k < channels; k++) diff = Math.max(diff, Math.abs(a.data[i + k] - b.data[i + k]));
    if (diff === 0) continue;
    const x = px % width;
    const y = (px - x) / width;
    if (skip.length > 0 && inside(skip, x, y)) continue;
    count++;
    max = Math.max(max, diff);
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  return { same: count === 0, sizeMismatch: false, count, bbox: count ? [x0, y0, x1, y1] : null, max };
}

/** 쪽 공간 상자 → 화면(그림) 화소 상자. 화면과 같은 행렬(core/coords.ts pageViewMatrix — PDF.js 의 getViewport 와 같다)을 거친다 */
export function boxToPixels(g, scale, [x0, y0, x1, y1]) {
  const m = pageViewMatrix(g, scale);
  const pts = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([x, y]) => applyMatrix(m, pageSpaceToPdf(g, { x, y })));
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  return [Math.floor(Math.min(...xs)), Math.floor(Math.min(...ys)), Math.ceil(Math.max(...xs)), Math.ceil(Math.max(...ys))];
}

const union = (a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];

/**
 * 개체가 그려질 수 있는 쪽 공간 상자 + margin. objectBounds(기하)에 도형의 선 굵기 절반, 화살촉 세 점을 더하고, 메모는 저장되는 /Rect
 * (at 에서 아래로 20)와 쪽의 그리는 회전에서 규격 뷰어가 세우는 아이콘 상자(noteIconBox)를 합친다 — PDF.js 는 앞의 것, poppler 는 뒤의 것에 그린다
 */
export function objectExtent(o, rotation, margin = 2) {
  let b = objectBounds(o, rotation);
  if (o.kind === "shape" && o.stroke !== null) b = grow(b, o.strokeWidth / 2);
  if (o.kind === "line" && o.arrow) {
    const head = arrowHead(o.from, o.to, o.strokeWidth);
    if (head !== null) for (const p of [head.tip, head.left, head.right]) b = union(b, [p.x, p.y, p.x, p.y]);
    b = grow(b, o.strokeWidth / 2);
  }
  if (o.kind === "note") b = union(noteIconBox(o.at, 0), noteIconBox(o.at, rotation));
  return grow(b, margin);
}

const WS = new Set([0x00, 0x09, 0x0a, 0x0c, 0x0d, 0x20]);
const DELIM = new Set([0x28, 0x29, 0x3c, 0x3e, 0x5b, 0x5d, 0x7b, 0x7d, 0x2f, 0x25]);

/**
 * 내용 스트림들을 이어 읽어(뷰어처럼 스트림 경계를 넘어 센다) 넘치는 Q(그때 열린 q 가 없는 Q)의 자리 [스트림 차례, 바이트 자리] 를 찾는다.
 * 엔진(content-balance.ts)과 따로 쓴 검사용 셈이다 — 문자열·16진 문자열·주석·인라인 그림(ID … EI) 안은 건너뛰고, 낱말은 공백·구분자로만
 * 나눈다(붙은 연산자 BDCq 는 나누지 않는다 — 그런 q 를 놓치면 넘치는 Q 후보가 늘 뿐이라 아래 판정이 거짓 실패를 내지 않는다)
 */
function excessQ(streams) {
  const out = new Set();
  let depth = 0, inImage = false;
  streams.forEach((b, k) => {
    let i = 0;
    while (i < b.length) {
      const c = b[i];
      if (WS.has(c)) { i++; continue; }
      if (inImage) { // EI 낱말까지 건너뛴다
        if (c === 0x45 && b[i + 1] === 0x49 && WS.has(b[i - 1]) && (i + 2 >= b.length || WS.has(b[i + 2]))) inImage = false, i += 2;
        else i++;
        continue;
      }
      if (c === 0x25) { while (i < b.length && b[i] !== 0x0a && b[i] !== 0x0d) i++; continue; }
      if (c === 0x28) { // (문자열) — 괄호 짝·\ 건너뛰기
        let n = 0;
        for (; i < b.length; i++) {
          if (b[i] === 0x5c) { i++; continue; }
          if (b[i] === 0x28) n++;
          else if (b[i] === 0x29 && --n === 0) { i++; break; }
        }
        continue;
      }
      if (c === 0x3c && b[i + 1] !== 0x3c) { while (i < b.length && b[i] !== 0x3e) i++; i++; continue; }
      if (DELIM.has(c)) { i++; continue; }
      const start = i;
      while (i < b.length && !WS.has(b[i]) && !DELIM.has(b[i])) i++;
      const tok = String.fromCharCode(...b.subarray(start, i));
      if (tok === "q") depth++;
      else if (tok === "Q") depth > 0 ? depth-- : out.add(`${k}:${start}`);
      else if (tok === "ID") inImage = true;
    }
  });
  return out;
}

/** 원래 스트림 k 를 Q 만 공백으로 바꾼 사본인가 — 바꾼 자리가 모두 넘치는 Q 여야 한다(최종 검토 A2.M12: 전에는 아무 Q 나 통과) */
const isQCopy = (orig, copy, k, excess) => {
  if (orig.length !== copy.length) return false;
  let changed = 0;
  for (let i = 0; i < orig.length; i++) {
    if (orig[i] === copy[i]) continue;
    if (orig[i] !== 0x51 || copy[i] !== 0x20 || !excess.has(`${k}:${i}`)) return false;
    changed++;
  }
  return changed > 0;
};
const sameBytes = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * 원래 내용 스트림(풀린 바이트)의 불변(스펙 7.1-2, 설계 결정 13). before = 개체 없는 저장의 그 쪽 /Contents, after = 개체를 넣은 저장의
 * 그 쪽 /Contents([앞 q, …원래, 덧붙인 것]). 짝 없는 Q 를 공백으로 바꾼 사본(withoutExcessQ)은 통과로 두고 qCopies 로 센다
 */
export function compareOriginalStreams(before, after) {
  const middle = after.slice(1, -1);
  if (middle.length !== before.length) return { status: "FAIL", qCopies: 0, changed: [], reason: `원래 내용 스트림 수 ${before.length}, 감싼 뒤 ${middle.length}` };
  const changed = [];
  const excess = excessQ(before);
  let qCopies = 0;
  middle.forEach((m, i) => {
    if (sameBytes(m, before[i])) return;
    if (isQCopy(before[i], m, i, excess)) qCopies++;
    else changed.push(i);
  });
  return changed.length ? { status: "FAIL", qCopies, changed, reason: `바뀐 원래 내용 스트림 ${changed.length}개(번호 ${changed.join(",")})` } : { status: "PASS", qCopies, changed, reason: null };
}

const squashAll = (s) => s.replace(/\s+/gu, "");

const counts = (text) => {
  const m = new Map();
  for (const ch of text) m.set(ch, (m.get(ch) ?? 0) + 1);
  return m;
};

/** pool(글자 → 개수)에서 needle 의 글자를 개수까지 모두 꺼낼 수 있는가(꺼낸 만큼 pool 에서 뺀다 — 기운 글끼리 같은 글자를 두 번 세지 않게) */
function takeAll(pool, needle) {
  const need = counts(needle);
  if ([...need].some(([ch, n]) => (pool.get(ch) ?? 0) < n)) return false;
  for (const [ch, n] of need) pool.set(ch, pool.get(ch) - n);
  return true;
}

/**
 * pdftotext 출력(extracted)에서 넣은 글(expected)을 찾는다. 공백·줄바꿈·쪽 나눔을 모두 걷고 이어진 글로 먼저 찾는다. 못 찾은 글은 기운 글이나
 * 원래 글과 겹친 글이다 — pdftotext 가 다른 줄과 섞고 차례도 바꿔 낸다(과제 19 실측). 그런 글은 (결과의 글자 − 기준(baseline: 개체 없는
 * 저장의 추출)의 글자 − 이어서 찾은 글의 글자)에서 제 글자를 개수까지 모두 꺼낼 수 있으면 mixed(섞여 나옴), 아니면 missing.
 * 원래 글의 글자로는 채울 수 없으므로 넣은 글의 글자가 하나라도 추출되지 않으면 missing 이 된다(차례만 보지 않는다)
 */
/** text(공백을 걷은)에서 removed 의 글자를 개수만큼 앞에서부터 뺀다 — 지운 쪽 글을 뺀 "남은 쪽들의 글" 기준을 만든다(검사 5) */
export function withoutChars(text, removed) {
  const left = counts(squashAll(removed));
  let out = "";
  for (const ch of squashAll(text)) {
    const n = left.get(ch) ?? 0;
    if (n > 0) left.set(ch, n - 1);
    else out += ch;
  }
  return out;
}

export function textMissing(extracted, expected, baseline = "") {
  let flat = squashAll(extracted);
  const found = expected.filter((t) => flat.includes(squashAll(t)));
  const rest = expected.filter((t) => !found.includes(t));
  for (const t of found) flat = flat.replace(squashAll(t), "");
  const pool = counts(flat);
  for (const [ch, n] of counts(squashAll(baseline))) pool.set(ch, (pool.get(ch) ?? 0) - n);
  const mixed = rest.filter((t) => takeAll(pool, squashAll(t)));
  return { missing: rest.filter((t) => !mixed.includes(t)), mixed };
}

/** (x, y) 화소가 rgb 와 각 성분 tol 안인가 */
export function colorNear(r, x, y, rgb, tol = 8) {
  const i = (y * r.width + x) * r.channels;
  const got = [r.data[i], r.data[i + 1], r.data[i + 2]];
  return { ok: got.every((v, k) => Math.abs(v - rgb[k]) <= tol), got };
}

/** rgb(±tol) 화소들의 무게 중심. 화소 (x, y) 는 [x, x+1) 칸이므로 가운데 x + 0.5 로 센다(연속 좌표의 기대 자리와 견주려고) */
export function centroid(r, rgb, tol) {
  let sx = 0, sy = 0, n = 0;
  for (let y = 0; y < r.height; y++) {
    for (let x = 0; x < r.width; x++) {
      const i = (y * r.width + x) * r.channels;
      if (Math.abs(r.data[i] - rgb[0]) > tol || Math.abs(r.data[i + 1] - rgb[1]) > tol || Math.abs(r.data[i + 2] - rgb[2]) > tol) continue;
      sx += x; sy += y; n++;
    }
  }
  return n === 0 ? null : { x: sx / n + 0.5, y: sy / n + 0.5, n };
}

/** 내용 스트림 글에서 Tj 의 16진 문자열(대문자) */
export function hexTokens(text) {
  return new Set([...text.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)].map((m) => m[1].toUpperCase()));
}

const utf16 = (hex) => {
  const units = [];
  for (let i = 0; i + 4 <= hex.length; i += 4) units.push(parseInt(hex.slice(i, i + 4), 16));
  return String.fromCharCode(...units);
};

/** ToUnicode CMap 의 bfchar·bfrange(목적지가 16진 하나인 꼴) → 글리프 16진(대문자) → 글자 */
export function parseToUnicode(text) {
  const map = new Map();
  for (const block of text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const m of block[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) map.set(m[1].toUpperCase(), utf16(m[2]));
  }
  for (const block of text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const m of block[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) {
      const lo = parseInt(m[1], 16), hi = parseInt(m[2], 16), dst = parseInt(m[3], 16);
      for (let c = lo; c <= hi && c - lo < 65536; c++) map.set(c.toString(16).toUpperCase().padStart(m[1].length, "0"), String.fromCodePoint(dst + c - lo));
    }
  }
  return map;
}

/** 모든 스트림(쓰이지 않는 것 포함)의 날바이트·풀린 바이트. 암호 문서는 password 로 푼다 */
async function allStreams(bytes, password) {
  const doc = await openLib(bytes, password);
  const out = [];
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    let decoded = null;
    try { decoded = decodePDFRawStream(obj).decode(); } catch { /* 풀지 못하는 필터 — 날바이트만 */ }
    out.push({ raw: obj.contents, decoded });
  }
  return out;
}

const sha = (b) => createHash("sha256").update(b).digest("hex");
const be16 = (s) => Uint8Array.from([...s].flatMap((ch) => { const c = ch.charCodeAt(0); return [c >> 8, c & 0xff]; }));
const hexBytes = (h) => Uint8Array.from(h.match(/../g), (x) => parseInt(x, 16));

/**
 * 지운 것이 남았는가(스펙 7.1-4): 파일 날바이트·모든 스트림을 푼 것·모든 간접 객체의 문자열 값(leak-search.ts 의 세 겹)에서
 * strings(latin1·UTF-8·UTF-16BE), hexes(글리프 16진 — 글로 적힌 대·소문자와 문자열 값의 바이트), 모든 스트림의 날·풀린 바이트 SHA-256 이
 * hashes 에 드는지, ToUnicode 에 chars 의 글자가 대응되는지. 찾은 것: [{ kind, value }]
 */
export async function findLeftovers(bytes, { strings = [], hexes = [], hashes = [], chars = [] }, password = null) {
  const needles = [
    ...strings.flatMap((s) => [{ kind: "string", value: s, n: s }, { kind: "string", value: s, n: new TextEncoder().encode(s) }, { kind: "string", value: s, n: be16(s) }]),
    ...hexes.flatMap((h) => [{ kind: "hex", value: h, n: h.toUpperCase() }, { kind: "hex", value: h, n: h.toLowerCase() }, { kind: "hex", value: h, n: hexBytes(h) }]),
  ];
  const hit = needles.length ? await appearsAnywhereMany(bytes, needles.map((x) => x.n), lockPassword(bytes, password)) : new Set();
  const found = new Map();
  for (const i of hit) found.set(`${needles[i].kind}:${needles[i].value}`, { kind: needles[i].kind, value: needles[i].value });
  if (hashes.length || chars.length) {
    const want = new Set(hashes);
    for (const s of await allStreams(bytes, password)) {
      for (const b of [s.raw, s.decoded]) if (b && want.has(sha(b))) found.set(`hash:${sha(b)}`, { kind: "hash", value: sha(b) });
      const text = s.decoded ? Buffer.from(s.decoded).toString("latin1") : "";
      if (chars.length && text.includes("beginbf")) {
        for (const v of parseToUnicode(text).values()) for (const c of chars) if (v.includes(c)) found.set(`char:${c}`, { kind: "char", value: c });
      }
    }
  }
  return [...found.values()];
}

export const sha256 = sha;
