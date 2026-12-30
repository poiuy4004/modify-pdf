// 시험 전용(3단계 과제 7, 재검토 I2): 텍스트 쓰기의 결정성이 앞 요청에 매이지 않는가. 새 프로세스로 돌려(워커의 글꼴 캐시가 빈 상태)
// 목표 글의 저장·미리보기 바이트 해시를 낸다. 사용: node text-history.ts <글꼴> <fresh|씨앗>
//   fresh: 앞 요청 없이 목표 글만. 씨앗: 합자 글자(ﬁ 등)를 섞은 글 30개를 무작위 차례로 미리보기·저장·배치 재기 한 뒤 목표 글.
import { createHash } from "node:crypto";
import { PDFDocument } from "@cantoo/pdf-lib";
import { createDocState } from "../../core/doc-state.ts";
import { previewState } from "../../core/preview-state.ts";
import { FONT_KEYS } from "../../core/objects.ts";
import type { FontKey } from "../../core/objects.ts";
import { createSession } from "../session.ts";
import { fontPayload } from "./fonts.ts";
import { withObjects } from "./preview-docs.ts";
import { textObj } from "./text-docs.ts";

export const HISTORY_TARGET = "목표 글: 豈 豈 ① ➀ x‑y x-y ～〜 ／∕ office file flow waffle … 가나… 晩晚 ⋯ ‧・ ＡＢ 😀 aאb 가 나 다 a——b ———c 〳〵";
export const HISTORY_POOL = [
  "가나다 라마", "豈 먼저", "➀ 먼저 ①", "x‑y", "〜 물결", "∕", "efficient office", "ﬁ", "ﬀ", "ﬃ", "ﬂow", "ﬄ ﬅ ﬆ", "⋯ 그리고 …", "‧",
  "晚 晩", "Ｔｅｓｔ", "😀", "א", "ㄱㄴ ᄀ ㅤ", "가̀", "  　", " nb", "ʻokina ‘q’", "⼀ 一", "〈〉 〈〉", "a b c", "漢字 カタカナ", "ㆍ중점·", "℃ ㎏", "끝.", "⸺ ⸻", "〱 〲", "——",
];

async function run(font: FontKey, mode: string): Promise<string> {
  const fonts = fontPayload(...FONT_KEYS);
  const s = createSession({ now: () => new Date(Date.UTC(2026, 0, 1)), onInternalError: (e) => console.error(e) });
  const d = await PDFDocument.create({ updateMetadata: false });
  d.addPage([595, 842]);
  d.addPage([595, 842]);
  const bytes = (await d.save({ useObjectStreams: false })).buffer as ArrayBuffer;
  let id = 1;
  await s.handle({ id: id++, type: "open", sourceId: "s1", bytes: bytes.slice(0) });
  const base = createDocState({ id: "s1", name: "a.pdf", byteLength: bytes.byteLength, pageCount: 2 });
  const [p1, p2] = base.order as [string, string];
  const objOf = (t: string) => textObj(t, { font, size: 12, frame: { cx: 297, cy: 500, w: 400, h: 200, angle: 0 } });
  const ok = (r: unknown): { bytes: ArrayBuffer } => {
    const res = (r as { response: { ok: boolean; result?: { bytes: ArrayBuffer } } }).response;
    if (!res.ok) throw new Error(JSON.stringify(res));
    return res.result!;
  };
  if (mode !== "fresh") {
    let seed = Number(mode);
    const rnd = (): number => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32;
    const order = [...HISTORY_POOL].sort(() => rnd() - 0.5);
    for (const t of order) {
      const st = withObjects(base, { [p1]: [objOf(t)], [p2]: rnd() < 0.5 ? [objOf(order[Math.floor(rnd() * order.length)]!)] : [] });
      ok(rnd() < 0.5
        ? await s.handle({ id: id++, type: "preview", sourceId: "s1", state: previewState(st, rnd() < 0.5 ? p1 : p2), assets: { images: {}, fonts } })
        : await s.handle({ id: id++, type: "build", sourceId: "s1", state: st, assets: { images: {}, fonts } }));
      if (rnd() < 0.3) await s.handle({ id: id++, type: "layout-text", input: { text: t, font, size: 12, lineHeight: 1.4, align: "left", width: 400 }, fonts });
    }
  }
  const st = withObjects(base, { [p1]: [objOf(HISTORY_TARGET)], [p2]: [objOf(`둘째 쪽 ${HISTORY_TARGET.slice(0, 20)}`)] });
  const built = ok(await s.handle({ id: id++, type: "build", sourceId: "s1", state: st, assets: { images: {}, fonts } }));
  const preview = ok(await s.handle({ id: id++, type: "preview", sourceId: "s1", state: previewState(st, p1), assets: { images: {}, fonts } }));
  const h = (b: ArrayBuffer): string => createHash("sha256").update(new Uint8Array(b)).digest("hex");
  return `${h(built.bytes)} ${h(preview.bytes)}`;
}

if (process.argv[1] === import.meta.filename) console.log(await run(process.argv[2] as FontKey, process.argv[3] ?? "fresh"));
