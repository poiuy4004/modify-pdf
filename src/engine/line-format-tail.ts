// 줄이 끝난 직후의 그래픽 상태 확인(4단계 B 과제 4 수정 1 — 검토 Minor 1 승격, 계획 D10 ⑤ 의 틈): ⑤ 는 줄 밖 **글자**의 상태만 보므로,
// 서식 줄이 쪽의 마지막 글자이거나 줄 뒤에 경로가 먼저 그려지면 되적기를 빠뜨린 계획도 지나간다. 그래서 서식 줄의 끝 글자가 든 찍기 명령의
// 끝 자리에 시험용 찍기(끝 글자와 같은 코드 하나)를 C1·C2 의 같은 자리에 끼워 다시 읽고, 그 글자의 상태(글자 상태·채움·획 상태 모두 —
// 서식이 바꾸는 w·j·d·불투명도·Tr·채움/획 색과 공간)와 원점이 C1 과 같은지 본다. 시험용 내용은 확인에만 쓰고 버린다.
// 그 자리 바로 뒤가 ET 면 원점은 보지 않는다(과제 5 확장): 글자 행렬·펜은 ET 에서 버려지고 다음 BT 가 단위 행렬로 다시 정하므로(ISO 32000-1 9.4.1)
// 크기 서식은 거기서 Tlm·펜을 되돌리지 않는다(최소 꼴). 상태(크기·색 등 — ET 뒤에도 남는 그래픽 상태)는 그대로 본다.
// 형제 q/Q 블록 줄(과제 12a)은 줄 끝 블록을 닫는 Q 뒤도 본다: 깊이 −1(블록 사이 — 바깥 상태)에 잘못 끼운 명령은 줄 끝 블록 안에서는 그 블록이
// 덮어 보이지 않고, 닫는 Q 뒤 바깥 상태에 남아 줄 밖으로 샌다.
import type { Glyph, PageRead } from "./line-glyphs.ts";
import { readGlyphs } from "./line-glyphs.ts";
import type { ResourceView } from "./line-resources.ts";
import { applyPatches, type Patch } from "./line-patch.ts";
import { moved, sameOutside, type FormatCheck } from "./line-format-verify.ts";
import { endsText } from "./line-format-size-walk.ts";
import { firstEnding, pageCommands, type PageCommands } from "./line-format-span.ts";
import { pdfName } from "./line-keep-syntax.ts";
import { exact } from "./content-ops.ts";

/**
 * 서식 줄 하나: 원본 줄 번호, C1 의 끝 글자 색인, 그 줄의 서식 패치(C1 기준), outer = 범위가 깊이 −1 로 내려가는 형제 q/Q 블록 줄(과제 12a —
 * 줄 끝 블록을 닫는 Q 뒤의 바깥 상태도 본다)
 */
export interface LineEnd { readonly line: number; readonly last: number; readonly patches: readonly Patch[]; readonly outer?: boolean }

const latin = (s: string): Uint8Array => Uint8Array.from(s, (c) => c.charCodeAt(0));
const growth = (p: Patch): number => p.bytes.length - (p.end - p.start);

/** 시험용 찍기 하나: 줄, C1 자리, 원점을 볼지, 끼울 글 */
interface Probe { readonly line: number; readonly x: number; readonly origin: boolean; readonly text: string }

/**
 * 자리 from 부터 깊이를 0 으로 세어 처음 −1 로 내려가는 Q 의 끝(줄 끝 블록을 닫는 Q). 없으면 null. 이분 탐색으로 from 근처에서 시작한다 —
 * 서식 줄마다 쪽 명령을 처음부터 훑지 않는다(과제 12a 수정 1 — 검토 Minor 1)
 */
function closingQ(cmds: PageCommands, from: number): number | null {
  let d = 0;
  for (let i = firstEnding(cmds.list, from); i < cmds.list.length; i++) {
    const c = cmds.list[i]!;
    if (c.start < from) continue;
    if (c.op === "q") d++;
    else if (c.op === "Q" && --d < 0) return c.end;
  }
  return null;
}

/** C1 자리 x 의 C2 자리: 줄 i 까지의 패치 가운데 x 에서 또는 앞에서 끝난 것 + 뒤 줄 패치 가운데 x 앞에서 끝난 것의 길이 변화 */
const mapped = (ends: readonly LineEnd[], i: number, x: number): number =>
  ends.reduce((acc, o, j) => acc + o.patches.reduce((a, p) => a + ((j <= i ? p.end <= x : p.end < x) ? growth(p) : 0), 0), x);

/** 시험용 찍기를 끼운 내용을 읽어 찍기마다 그 글자(찍기 명령의 시작 자리로 찾는다). 읽지 못하면 null */
function probeGlyphs(content: Uint8Array, res: ResourceView, at: readonly { readonly x: number; readonly text: string }[]): { glyphs: (Glyph | undefined)[]; count: number } | null {
  const read = readGlyphs(applyPatches(content, at.map((p) => ({ start: p.x, end: p.x, bytes: latin(p.text) }))), res);
  if (read === null) return null;
  const byStart = new Map(read.shows.map((s) => [s.start, s] as const));
  let shift = 0;
  const glyphs = at.map((p) => {
    const s = byStart.get(p.x + shift + p.text.indexOf("<"));
    shift += p.text.length;
    return s === undefined || s.count < 1 ? undefined : read.glyphs[s.first];
  });
  return { glyphs, count: read.glyphs.length };
}

/**
 * ends(줄 차례)마다 줄 끝 직후의 상태가 C1 과 C2 에서 같은가. 시험용 찍기는 끝 글자가 든 찍기 명령의 끝 자리에(한 찍기 명령을 여러 서식 줄이
 * 나눠 쓰면 마지막 줄의 것으로 한 번), outer 줄은 줄 끝 블록을 닫는 Q 뒤에도(BT·끝 글자의 글꼴과 크기·ET 로 감싸 — 글꼴은 같게 정하므로 이 시험은
 * 글꼴 밖의 상태를 본다. q/Q 가 든 줄은 크기 서식을 받지 않는다) 끼운다. C2 의 같은 자리는 mapped — 같은 자리에서 시작하는 다음 서식 줄의 앞 명령은
 * 넣지 않는다. 어긋나면(다시 읽지 못함·시험용 글자를 찾지 못함·바깥 시험의 글꼴 이름이 없음 포함) 그 서식 줄
 */
export function checkLineEnds(c1: Uint8Array, c2: Uint8Array, read: PageRead, res: ResourceView, ends: readonly LineEnd[]): FormatCheck {
  const cmds = ends.some((e) => e.outer === true) ? pageCommands(c1) : null;
  const probes: (Probe & { readonly x2: number })[] = [];
  for (const [i, e] of ends.entries()) {
    const g = read.glyphs[e.last]!, s = read.shows[g.show]!;
    const code = `<${g.unit.code.toString(16).padStart(2 * g.unit.bytes, "0")}>`;
    probes.push({ line: e.line, x: s.end, x2: mapped(ends, i, s.end), origin: !endsText(c1, s.end), text: ` ${code} Tj ` });
    if (cmds === null || e.outer !== true) continue;
    const x = closingQ(cmds, s.end);
    if (x === null) continue; // 닫는 Q 가 없으면 바깥으로 돌아가지 않는다 — 줄 끝 블록 안 시험이 본다
    const font = g.fontName === null ? null : pdfName(g.fontName);
    if (font === null) return { ok: false, line: e.line };
    probes.push({ line: e.line, x, x2: mapped(ends, i, x), origin: true, text: ` BT ${font} ${exact(g.state.size)} Tf ${code} Tj ET ` });
  }
  const sorted = probes.map((p, k) => ({ p, k })).sort((a, b) => a.p.x - b.p.x || a.k - b.k).map(({ p }) => p)
    .filter((p, i, all) => all[i + 1]?.x !== p.x);
  if (sorted.length === 0) return { ok: true };
  const r1 = probeGlyphs(c1, res, sorted), r2 = probeGlyphs(c2, res, sorted.map((p) => ({ x: p.x2, text: p.text })));
  if (r1 === null || r2 === null || r1.count !== r2.count) return { ok: false, line: sorted[0]!.line };
  for (const [i, p] of sorted.entries()) {
    const a = r2.glyphs[i], b = r1.glyphs[i];
    if (a === undefined || b === undefined || (p.origin && moved(a, b)) || !sameOutside(a, b)) return { ok: false, line: p.line };
  }
  return { ok: true };
}
