// 칸마다 글꼴 준비(5단계 C D10·D29): 한글은 칸 전용 Noto 부분 글꼴, 영문은 이름별로 한 번 넣은 표준 14. 모두 /DR 사본에 등록한다.
import { StandardFonts } from "@cantoo/pdf-lib";
import type { PDFDict, PDFDocument, PDFFont, PDFRef } from "@cantoo/pdf-lib";
import type { FontHint } from "../core/form-fields.ts";
import { fieldFont, isSubstitute } from "../core/form-font.ts";
import { EngineError } from "./errors.ts";
import { registerDrFont } from "./form-dr.ts";
import { FontShelf } from "./font-shelf.ts";
import type { AssetPayload } from "./protocol.ts";
import { embedSubset } from "./subset-font.ts";

export interface PickedFont { readonly font: PDFFont; readonly key: string; readonly substitute: boolean }
export interface FormFonts {
  /** 칸 하나의 글꼴. 그릴 수 없는 글자(Noto 글리프 0, 줄바꿈 제외)면 null. sans 인데 짐에 sans-400 이 없으면 font-unavailable */
  forField(text: string, hint: FontHint): Promise<PickedFont | null>;
  /** 이 저장이 /DR 에 넣은 이름 → 글꼴 ref */
  readonly registered: ReadonlyMap<string, PDFRef>;
}

export function prepareFormFonts(pdf: PDFDocument, acroForm: PDFDict, assets: AssetPayload): FormFonts {
  const registered = new Map<string, PDFRef>();
  const owned = new WeakSet<PDFDict>();
  const standard = new Map<string, PDFFont>();
  let shelf: Promise<FontShelf> | null = null;

  const register = (font: PDFFont): string => {
    const key = registerDrFont(pdf.context, acroForm, font, owned);
    registered.set(key, font.ref);
    return key;
  };
  const sansShelf = (): Promise<FontShelf> => {
    shelf ??= FontShelf.create(assets.fonts).then((s) => {
      if (!s.has("sans-400")) throw new EngineError("font-unavailable", "대체 한글 글꼴이 준비되지 않았습니다");
      pdf.registerFontkit(s.fontkit());
      return s;
    });
    return shelf;
  };
  const sansFont = async (text: string): Promise<PDFFont | null> => {
    const s = await sansShelf();
    const glyphs = s.font("sans-400").glyphsForString(text.replace(/[\r\n]/g, ""));
    if (glyphs.some((g) => g.id === 0)) return null;
    return embedSubset(pdf, s, "sans-400", [...new Set(glyphs.map((g) => g.id))]);
  };

  return {
    registered,
    async forField(text, hint) {
      const f = fieldFont(text, hint);
      let font: PDFFont | null;
      if (f.kind === "sans-400") font = await sansFont(text);
      else {
        font = standard.get(f.name) ?? pdf.embedStandardFont(f.name as StandardFonts);
        standard.set(f.name, font);
      }
      return font === null ? null : { font, key: register(font), substitute: isSubstitute(f, hint) };
    },
  };
}
