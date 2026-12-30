// 글꼴 흐름의 세션 기억(4단계 C D4·D19·D21). 열쇠는 조각 열쇠(FontSlot.key = `${원본 번호}:${참조}`)와 글꼴 열쇠다.
//  - sample: 조각의 판정 입력(판정 워커의 PDF.js 글자표 → 조각 — 조각마다 한 번 짓는다)
//  - verdict: (조각, 글꼴) → 판정. 바이트를 놓아도 남는다(같은 파일을 다시 올리면 다시 판정하지 않는다 — D21)
//  - choice: 조각 → 사용자가 고른·자동으로 정한 글꼴(D19 ①). 그 글꼴의 바이트를 놓으면 지운다(forgetChoices)
// 문서가 바뀌면 모두 비운다(clear). 브라우저 저장소에 남기지 않는다.
import type { GlyphFontKey, LineFontChoice } from "../core/glyph-font-key.ts";
import type { SampleFromPdf } from "../judge/pdf-font-match.ts";
import type { JudgeVerdict } from "../judge/same-font.ts";

export interface LineFontMemory {
  sample(slot: string): SampleFromPdf | undefined;
  setSample(slot: string, s: SampleFromPdf): void;
  verdict(slot: string, font: GlyphFontKey): JudgeVerdict | undefined;
  setVerdict(slot: string, font: GlyphFontKey, v: JudgeVerdict): void;
  choice(slot: string): LineFontChoice | undefined;
  setChoice(slot: string, c: LineFontChoice): void;
  /** 그 글꼴들을 고른 기억을 지운다(판정 기억은 남긴다) */
  forgetChoices(keys: Iterable<GlyphFontKey>): void;
  clear(): void;
}

const pair = (slot: string, font: GlyphFontKey): string => `${slot}\u0000${font}`;

export function createLineFontMemory(): LineFontMemory {
  const samples = new Map<string, SampleFromPdf>();
  const verdicts = new Map<string, JudgeVerdict>();
  const choices = new Map<string, LineFontChoice>();
  return {
    sample: (slot) => samples.get(slot),
    setSample: (slot, s) => void samples.set(slot, s),
    verdict: (slot, font) => verdicts.get(pair(slot, font)),
    setVerdict: (slot, font, v) => void verdicts.set(pair(slot, font), v),
    choice: (slot) => choices.get(slot),
    setChoice: (slot, c) => void choices.set(slot, c),
    forgetChoices(keys) {
      const gone = new Set(keys);
      for (const [slot, c] of [...choices]) if (gone.has(c.key)) choices.delete(slot);
    },
    clear() {
      samples.clear();
      verdicts.clear();
      choices.clear();
    },
  };
}
