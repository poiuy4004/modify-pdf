// 줄 크기(4단계 B 과제 5 — 계획 D8, 검사 F7): 줄 앞에 배율 건 Tf, 줄 안 Tf 는 크기 피연산자만 배율, 줄 뒤에 원래 Tf(원본 값 그대로 — exact)와
// 원래 펜·줄 행렬(Tlm)로 되돌리는 명령. 기준선은 그대로이고 뒤 글자는 같은 줄 안에서만 밀린다(범위 안의 Tm·T*·BT·ET·Tz·'·" 는 scanSpan 이 막는다 — F6).
// 늘어난 펜 거리 Δ 는 줄 글자의 전진과 범위 안 TJ 숫자가 늘어난 양이다(ISO 32000-1 9.4.4 — line-glyph-state.ts 의 advance·adjustment 와 같은 식).
// Tc·Tw 는 크기와 무관해 들지 않는다. 늘어난 크기는 k·Tfs 가 아니라 **실제로 쓴 문자열을 다시 읽은 값**이다(사전 검토 I1 — 확인 ④ 도 같은 값을 기대한다).
// Ts(글자 올림)는 배율을 받지 않는다(위첨자가 섞인 줄은 키우면 올림 비율이 줄어든다 — 한계, 사전 검토 M11).
//
// 줄 안 Td·TD(과제 5 확장 — 조정자 판정 라운드 1a, 틈은 수정 2): Td 는 Tlm 을 앞 Tlm 에 대해 (tx, ty) 옮기고 펜을 0 으로 되돌린다. 토막 i(앞 Td 뒤 ~ 이 Td 앞)의
// 글자가 Δᵢ(글자 공간) 늘었고 그 토막 끝과 다음 낱말 사이의 원래 틈이 틈ᵢ = txᵢ − (토막이 시작한 펜 + 토막의 원래 전진)이면(첫 토막은 줄 첫 글자의 펜 lead
// 에서 시작한다) tx' = exact(txᵢ + Δᵢ + (k − 1)·틈ᵢ) 로 다시 적는다 — 낱말과 틈을 함께 줄 첫 글자 기준으로 k 배(Tc·Tw 는 키우지 않는다). 그래서 새 틈은
// k·틈ᵢ 이고 em 도 k 배라 줄 묶기의 em 비율(가상 공백 0.2em, 줄 끊기 1.5em·되돌아감 0.5em)이 그대로다 — 음수 틈(겹쳐 놓은 낱말·되돌아가는 Td)도
// 같은 비율로 커질 뿐이라 받는다(줄 묶기가 0.5em 넘게 되돌아가는 것은 이미 다른 줄로 끊는다). 이동은 앞 Tlm 에 쌓이므로 j 번째 토막의 Tlm 은
// 원본보다 Σ_{i<j}(tx'ᵢ − txᵢ) 만큼 밀린다. ty 는 그대로(TD 의 TL = −ty 도).
// 줄 뒤: Tlm' = Tlm + S·(1,0)(S = Σ(tx' 을 다시 읽은 값 − tx), Tlm 의 첫 행 방향), 펜' = 원래 펜 P + 마지막 토막의 Δ. `-S 0 Td` 는 Tlm 을 원래 Tlm 으로 되돌리고
// 펜을 0 으로 만든다(TL 은 그대로 — TD 가 아니라 Td). 이어 `[N] TJ`(N = −P / (Tfs·Th), P 는 천분의 일 글자 공간)는 펜을 −N/1000·Tfs·Th = P 로 옮긴다
// — 되적은 Tf(원래 크기)와 끝 글자의 장평으로 셈하므로 줄 뒤 글자는 원래 Tlm·원래 펜에서 원래 크기로 찍힌다. 줄 끝 바로 뒤가 ET 면 Tlm·펜은 버려지므로
// Tf 되적기만 적는다(최소 꼴 — 줄 안 Td 가 없는 줄의 [N] TJ 도 같다).
import type { LineRefusal } from "../core/line-info.ts";
import type { Glyph, PageRead } from "./line-glyphs.ts";
import type { Patch } from "./line-patch.ts";
import type { FormatSpan, SpanOp } from "./line-format-span.ts";
import type { FormatParts } from "./line-format-bold.ts";
import { exact } from "./content-ops.ts";
import { pdfName, tokenPatch } from "./line-keep-syntax.ts";
import { endsText, readNumber, walkSpan, type SizeNumber, type SizeWalk } from "./line-format-size-walk.ts";

export type { SizeNumber } from "./line-format-size-walk.ts";

/** 배율 건 크기: 적을 문자열(exact — 지수 표기 없음)과 그것을 다시 읽은 값 */
export function writtenSize(size: number, k: number): { readonly text: string; readonly value: number } {
  const text = exact(size * k);
  const value = readNumber(Uint8Array.from(text, (c) => c.charCodeAt(0)), 0, text.length);
  if (value === null) throw new RangeError(`다시 읽지 못하는 크기 원문: ${text}`); // exact 는 늘 수를 적는다 — 프로그래밍 오류
  return { text, value };
}

/**
 * 펜 보정 N(F7): Δ(천분의 일 글자 공간) = Σ 글자 wᵢ·(Tfs'ᵢ − Tfsᵢ)·Thᵢ − Σ TJ 숫자 nⱼ·(Tfs'ⱼ − Tfsⱼ)·Thⱼ, `[N] TJ` 가 −N/1000·Tfs_end·Th_end 를
 * 옮기므로 N = Δ / (Tfs_end·Th_end). Tfs' = writtenSize(Tfs, k).value. 글자 폭을 모르거나 끝 크기·장평이 0 이거나 유한하지 않으면 null(format-ops)
 */
export function sizeCorrection(glyphs: readonly Glyph[], tjNumbers: readonly SizeNumber[], k: number, end: { readonly size: number; readonly hScale: number }): number | null {
  const delta = sizeGrowth(glyphs, tjNumbers, k);
  const n = delta === null ? null : delta / (end.size * end.hScale);
  return n !== null && Number.isFinite(n) ? n : null;
}

/** 늘어난 펜 거리 Δ(천분의 일 글자 공간 — 위 식). 글자 폭을 모르면 null */
export function sizeGrowth(glyphs: readonly Glyph[], tjNumbers: readonly SizeNumber[], k: number): number | null {
  const grow = (size: number): number => writtenSize(size, k).value - size;
  let delta = 0;
  for (const g of glyphs) {
    const w = g.font.width(g.unit);
    if (w === null) return null;
    delta += w * grow(g.state.size) * g.state.hScale;
  }
  for (const n of tjNumbers) delta -= n.value * grow(n.size) * n.hScale;
  return delta;
}

/** 줄 안 Tf 의 크기 피연산자(at[1])만 exact(v × k) 로 바꾸는 패치. 피연산자가 둘이 아니거나 크기가 수가 아니면 null */
export function scaledTf(op: SpanOp, bytes: Uint8Array, k: number): Patch | null {
  const at = op.at[1];
  if (op.at.length !== 2 || at === undefined) return null;
  const v = readNumber(bytes, at[0], at[1]);
  return v === null ? null : tokenPatch(bytes, at[0], at[1], writtenSize(v, k).text);
}

/**
 * 줄 안 Td·TD 의 tx 패치와 S(쓴 tx 를 다시 읽은 값 − 원래 tx 의 합, 글자 공간). i 번째 Td·TD 의 tx 에 앞 토막의 Δᵢ 와 (k − 1)·틈ᵢ 를 더한다
 * (과제 5 수정 2 — 낱말 틈도 배율로). 틈ᵢ = txᵢ − (앞 토막이 시작한 펜 + 앞 토막의 원래 전진) — 첫 토막은 줄 첫 글자의 펜(lead)에서 시작한다.
 * 셈할 수 없으면(폭을 모르는 글자·유한하지 않은 값) null
 */
function shiftedMoves(content: Uint8Array, walk: SizeWalk, k: number): { readonly patches: Patch[]; readonly shift: number } | null {
  const patches: Patch[] = [];
  let shift = 0;
  for (const [i, move] of walk.moves.entries()) {
    const seg = walk.segments[i]!, delta = sizeGrowth(seg.glyphs, seg.numbers, k);
    const gap = move.tx - (i === 0 ? walk.lead : 0) - seg.advance / 1000;
    const tx = delta === null ? NaN : move.tx + delta / 1000 + (k - 1) * gap;
    if (!Number.isFinite(tx)) return null;
    const text = exact(tx), at = move.op.at[0]!;
    // S 는 쓴 문자열을 다시 읽은 값으로 셈한다. exact 가 전체 정밀도라 지금은 tx 그대로 더한 것과 같은 수(동치)이지만, 적는 꼴이 바뀌어도
    // "실제로 쓴 값"으로 되돌리도록 이 꼴을 지킨다(크기 ④ 의 sizeAfter 와 같은 까닭 — 과제 5 재검토 m4). exact 는 늘 수를 적는다(writtenSize 와 같다)
    shift += readNumber(Uint8Array.from(text, (c) => c.charCodeAt(0)), 0, text.length)! - move.tx;
    patches.push(tokenPatch(content, at[0], at[1], text));
  }
  return { patches, shift };
}

/**
 * 줄 뒤에서 Tlm·펜을 원본으로 되돌리는 명령(Tf 되적기 뒤에 잇는다). 줄 안 Td·TD 가 없으면 `[N] TJ`(N = Δ/(Tfs·Th)), 있으면 `-S 0 Td [N] TJ`
 * (N = −P/(Tfs·Th)). 끝 크기·장평으로 셈할 수 없으면 null
 */
function penBack(walk: SizeWalk, glyphs: readonly Glyph[], k: number, shift: number, end: Glyph): string | null {
  if (walk.moves.length === 0) {
    const n = sizeCorrection(glyphs, walk.segments[0]!.numbers, k, end.state);
    return n === null ? null : `[${exact(n)}] TJ`;
  }
  const n = -walk.pen / (end.state.size * end.state.hScale) + 0; // + 0: −0 을 0 으로
  return Number.isFinite(n) && Number.isFinite(shift) ? `${exact(-shift + 0)} 0 Td [${exact(n)}] TJ` : null;
}

/**
 * 크기 서식의 앞·뒤 명령과 줄 안 패치(배율 k). 앞 `/{첫 글자 폰트} {exact(크기 × k)} Tf`, 뒤 `/{끝 글자 폰트} {exact(원래 크기)} Tf` + penBack
 * (줄 끝 바로 뒤가 ET 면 뺀다). 줄 안 패치는 Tf 의 크기와 Td·TD 의 tx. 폰트 이름이 없거나(폼 안·gs 폰트) 적을 수 없거나, 줄 안 Tf·Td·TD 를
 * 읽지 못하거나, 보정을 셈할 수 없으면 format-ops
 */
export function sizeParts(content: Uint8Array, read: PageRead, span: FormatSpan, k: number): FormatParts | LineRefusal {
  const glyphs = read.glyphs.slice(span.first, span.last + 1);
  const g0 = glyphs[0]!, g1 = glyphs[glyphs.length - 1]!;
  const into = g0.fontName === null ? null : pdfName(g0.fontName), back = g1.fontName === null ? null : pdfName(g1.fontName);
  // 닿지 않는 그물(검토 Minor 5 — 변이로도 0 실패, 동치): 폼 안·gs 로 고른 글꼴의 글자는 범위 훑기·글자 읽기가 먼저 막는다. 되적을 글꼴을 적을 수
  // 없는 줄이 어떤 길로든 오면 잘못 고치지 않도록 남겨 둔다 — 지우지 않는다
  if (into === null || back === null) return "format-ops";
  const inside: Patch[] = [];
  for (const op of span.ops) {
    if (op.op !== "Tf") continue;
    const p = scaledTf(op, content, k);
    if (p === null) return "format-ops";
    inside.push(p);
  }
  const walk = walkSpan(content, read, span);
  const moves = walk === null ? null : shiftedMoves(content, walk, k);
  const pen = walk === null || moves === null ? null : penBack(walk, glyphs, k, moves.shift, g1);
  if (moves === null || pen === null) return "format-ops";
  const s1 = read.shows[g1.show]!, atEnd = g1.k === s1.first + s1.count - 1 && endsText(content, s1.end);
  const tf = `${back} ${exact(g1.state.size)} Tf`;
  return { head: `${into} ${writtenSize(g0.state.size, k).text} Tf`, back: atEnd ? tf : `${tf} ${pen}`, inside: [...inside, ...moves.patches] };
}
