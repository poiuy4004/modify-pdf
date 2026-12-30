// 조정자 판정 R1 의 확인(계획 D1·D2): 원본 줄을 지우고 블록의 ET 뒤에 q BT … ET Q 를 끼우면 지금 엔진이 그 글자를 기대한 색인·원점·상태로
// 다시 읽는가. 이 시험이 실패하면 과제 6~9 를 시작하지 않고 조정자에게 알린다(wrapAndAppend 대안).
// 검토 반영(과제 1 수정 1): 도장이 D2 처럼 Tc·Tw·Tz·Ts·채움색을 다시 적어 q/Q 격리를 실제로 쓴다(뒤 글자가 원래 상태를 지켜야 한다),
// ET 바로 뒤에 끼웠는지 보고, 회전·기울임·글자 올림·표시 내용 감싸기·내용 스트림 여러 개 경우를 더한다.
import assert from "node:assert/strict";
import { test } from "node:test";
import { PARAGRAPH_STAMP_TOL_PT } from "../core/paragraph-limits.ts";
import { exact } from "./content-ops.ts";
import { readGlyphs } from "./line-glyphs.ts";
import { applyLineEdits, relayoutLine } from "./line-apply.ts";
import { groupLines } from "./line-group.ts";
import { applyPatches } from "./line-patch.ts";
import { lineDoc, modelOf, simpleFont, textOf, widthsOf } from "./test-support/line-docs.ts";

const W = widthsOf({ A: 600, B: 600, C: 600, " ": 600 }, 32, 126);
const TAIL = " BT /F1 10 Tf 100 600 Td (ABC) Tj ET";
/** 문단 줄의 글자 상태(도장이 그대로 다시 적는다)와, 마지막 줄·뒤 블록이 쓰는 다른 상태(도장이 새면 달라진다) */
const S = "1 Tc 2 Tw 100 Tz 3 Ts 1 0 0 rg";
const RESET = "0 Tc 0 Tw 0 Ts 0 g";
/** grouped: 다시 묶은 줄이 막히지 않은 한 줄이어야 하는 경우(회전·기울임은 엔진이 막는다) */
interface Case { readonly name: string; readonly streams: readonly string[]; readonly grouped: boolean }
const CASES: readonly Case[] = [
  { name: "Td 줄바꿈", grouped: true, streams: [`BT /F1 10 Tf 12 TL 100 700 Td ${S} (AAA BBB) Tj 0 -12 Td (CCC AAA) Tj 0 -12 Td ${RESET} (BBB) Tj ET${TAIL}`] },
  { name: "T* 줄바꿈", grouped: true, streams: [`BT /F1 10 Tf 12 TL 100 700 Td ${S} (AAA BBB) Tj T* (CCC AAA) Tj T* ${RESET} (BBB) Tj ET${TAIL}`] },
  { name: "줄마다 BT", grouped: true, streams: [`BT /F1 10 Tf ${S} 1 0 0 1 100 700 Tm (AAA BBB) Tj ET BT /F1 10 Tf 1 0 0 1 100 688 Tm (CCC AAA) Tj ET BT /F1 10 Tf ${RESET} 1 0 0 1 100 676 Tm (BBB) Tj ET${TAIL}`] },
  { name: "q cm 안", grouped: true, streams: [`q 2 0 0 2 10 10 cm BT /F1 5 Tf 6 TL 45 345 Td ${S} (AAA BBB) Tj T* (CCC AAA) Tj T* ${RESET} (BBB) Tj ET Q${TAIL}`] },
  { name: "표시 내용(BDC·EMC)으로 감싼 블록", grouped: true, streams: [`/P <</MCID 0>> BDC BT /F1 10 Tf 12 TL 100 700 Td ${S} (AAA BBB) Tj T* (CCC AAA) Tj T* ${RESET} (BBB) Tj ET EMC${TAIL}`] },
  { name: "내용 스트림 둘(블록 뒤에서 갈린다)", grouped: true, streams: [`BT /F1 10 Tf 12 TL 100 700 Td ${S} (AAA BBB) Tj T* (CCC AAA) Tj T* ${RESET} (BBB) Tj ET`, TAIL] },
  // CTM 의 교차항·Tm 의 선형 부분(기울임·배율)·글자 올림(S 의 3 Ts) 이 모두 쓰인다. 기울어 엔진이 줄로 막으므로 grouped 를 요구하지 않는다
  { name: "기울인 CTM·Tm 선형 부분·글자 올림", grouped: false, streams: [`q 1.5 0.3 -0.2 1.2 10 10 cm BT /F1 5 Tf 1.2 0.1 -0.1 0.9 45 345 Tm ${S} (AAA BBB) Tj 0 -6 Td (CCC AAA) Tj 0 -6 Td ${RESET} (BBB) Tj ET Q${TAIL}`] },
  { name: "회전 CTM·기울인 Tm", grouped: false, streams: [`q 0 1 -1 0 500 100 cm BT /F1 10 Tf 1 0.2 -0.3 1 20 30 Tm ${S} (AAA BBB) Tj 0 -12 Td (CCC AAA) Tj 0 -12 Td ${RESET} (BBB) Tj ET Q${TAIL}`] },
];

for (const c of CASES) {
  test(`ET 뒤 끼우기 — ${c.name}: 찍은 글자가 ET.next 자리에 원점·상태 그대로 읽히고 뒤 글자는 새지 않는다`, async () => {
    const m = await modelOf(await lineDoc([c.streams], (x) => ({ F1: simpleFont(x, { widths: W, embedded: true }) })));
    const lineOne = m.lines[1]!;
    // 엔진이 막는 기울인·회전 줄은 줄 지우기가 거절하므로 그 줄의 Tj 명령을 바이트 패치로 직접 지운다(도장 확인에는 같은 일이다)
    const erasePatches = (): { start: number; end: number; bytes: Uint8Array }[] => {
      const ids = new Set(m.read.glyphs.slice(lineOne.first, lineOne.last + 1).map((g) => g.show));
      return [...ids].map((i) => ({ start: m.read.shows[i]!.start, end: m.read.shows[i]!.end, bytes: new Uint8Array(0) }));
    };
    let erased: { patches: readonly { start: number; end: number; bytes: Uint8Array }[] };
    if (c.grouped) {
      const r = applyLineEdits(m, [{ line: 1, print: lineOne.print, text: "" }], relayoutLine);
      assert.equal(r.outcomes[0]!.ok, true, JSON.stringify(r.outcomes[0]));
      erased = r;
    } else erased = { patches: erasePatches() };
    const last = m.read.glyphs[m.lines[2]!.last]!, show = m.read.shows[last.show]!;
    const et = m.read.moves.find((v) => v.op === "ET" && v.start >= show.end)!;
    const head = m.read.glyphs[lineOne.first]!;
    const [a, b, cc0, d] = show.tm, [ca, cb, cc, cd, ce, cf] = show.ctm;
    const det = ca * cd - cb * cc, px = head.x - ce, py = head.y - cf;
    // 글자 공간 원점 = 목표 점을 CTM 의 역으로 옮긴 것, 거기서 글자 올림(0, rise)을 Tm 의 선형 부분으로 뺀다(D2)
    const tx = (px * cd - py * cc) / det, ty = (py * ca - px * cb) / det;
    const rise = head.state.rise;
    const tm = [a, b, cc0, d, tx - rise * cc0, ty - rise * d];
    const stamp = ` q BT /F1 ${exact(last.state.size)} Tf ${S} ${tm.map(exact).join(" ")} Tm (CCC) Tj ET Q`;
    const out = applyPatches(m.content, [...erased.patches, { start: et.end, end: et.end, bytes: new TextEncoder().encode(stamp) }]);
    // 끼운 자리: 도장 바로 앞이 그 블록의 ET(BT 안에 q BT 가 겹치면 안 된다)
    assert.ok(textOf(out).includes(`ET${stamp}`), "도장은 ET 바로 뒤에 있어야 한다");
    const after = readGlyphs(out, m.deps.res)!;
    const gone = lineOne.last - lineOne.first + 1;
    assert.equal(after.glyphs.length, m.read.glyphs.length - gone + 3);
    const first = et.next - gone; // 도장 앞에서 끝난 계획의 delta 만큼 당겨진다
    assert.deepEqual(after.glyphs.slice(first, first + 3).map((g) => g.text), ["C", "C", "C"]);
    assert.ok(Math.abs(after.glyphs[first]!.x - head.x) < PARAGRAPH_STAMP_TOL_PT && Math.abs(after.glyphs[first]!.y - head.y) < PARAGRAPH_STAMP_TOL_PT);
    assert.deepEqual(after.glyphs[first]!.state, head.state);
    assert.notDeepEqual(head.state, m.read.glyphs[m.read.glyphs.length - 1]!.state, "시험의 전제: 도장 상태와 뒤 글자 상태가 달라야 새는 것이 보인다");
    // 뒤 블록의 글자는 원점·상태 그대로(q/Q 가 Tc·Tw·Ts·채움색을 가둔다), 찍은 줄은 다시 묶으면 한 줄
    const tail = after.glyphs[after.glyphs.length - 1]!, was = m.read.glyphs[m.read.glyphs.length - 1]!;
    assert.deepEqual([tail.x, tail.y, tail.state], [was.x, was.y, was.state]);
    const lines = groupLines(after, m.deps.rotate);
    const stamped = lines.find((l) => l.first === first && l.last === first + 2 && l.text === "CCC");
    assert.ok(stamped !== undefined);
    if (c.grouped) assert.equal(stamped.block, null);
  });
}
