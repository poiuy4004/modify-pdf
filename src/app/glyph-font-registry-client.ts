// 엔진 글꼴 등록소의 화면 쪽(4단계 C D5·G11·사전 검토 I5): 엔진 클라이언트의 보내기를 한 곳에서 감싸, 응답이 font-unknown 이면 그 오류가 실은
// 모르는 열쇠 **모두**의 바이트를 FontBytesSource 에서 얻어 묶음 등록 **한 번**(font-register 요청 하나 — 묶음끼리 서로 잊지 않는다)으로 넣고 같은
// 요청을 한 번 다시 보낸다(과제 5 수정 1 — I1). 다시 보낸 요청도 모르면 그 오류를 그대로 던진다(무한 되풀이 없음). 묶음이 상한을 넘으면 등록의
// font-limit 이 그대로 나간다. 다시 보낼 요청의 이미 등록된 열쇠(오류의 held)도 묶음과 함께 고정하고 합쳐 상한을 셈한다(재검토 N2) — 그 집합이 상한을
// 넘으면 font-unknown 이 아니라 font-limit.
// 워커가 다시 떠 등록소가 비었거나(onRespawn) 상한 때문에 잊힌 뒤에도 line-info·line-judge·line-replace·build·preview 가 모두 같은 길로 되살아난다 —
// 감싸기는 engine/client.ts 의 createEngineClient(opts.wrapSend) 한 곳에만 단다. 바이트는 창고의 것을 그대로 넘기고 워커로는 복사로 간다(transfer 아님).
import type { GlyphFontKey } from "../core/glyph-font-key.ts";
import { isGlyphFontKey } from "../core/glyph-font-key.ts";
import { EngineError } from "../engine/errors.ts";
import type { FontRegistration } from "../engine/protocol.ts";
import { MissingAssetError } from "./engine-payload.ts";

/** 글꼴 열쇠 → 바이트. 보유 글꼴은 font-store(받은 것만), 사용자 글꼴은 glyph-font-store. 없으면 null */
export interface FontBytesSource { bytes(key: GlyphFontKey): Uint8Array | null }

/** font-unknown 오류가 가리키는 열쇠들(겹침 없이). 그 밖의 오류거나 열쇠가 없으면 null */
function unknownFonts(e: unknown): GlyphFontKey[] | null {
  if (!(e instanceof EngineError) || e.code !== "font-unknown") return null;
  const keys = [...new Set((e.fonts ?? []).filter(isGlyphFontKey))];
  return keys.length > 0 ? keys : null;
}

/**
 * send 를 감싼다. q 는 다시 보낼 수 있는 요청(엔진 클라이언트에서는 보낼 때마다 새 Job 을 만드는 함수). register 는 감싸지 않은 묶음 등록 요청이다.
 * 바이트가 창고에 없으면 MissingAssetError(정상 흐름에서는 생기지 않는다 — 놓기는 이력 전체를 본다)
 */
export function withFontRetry<Q, R>(
  send: (q: Q) => Promise<R>,
  register: (fonts: readonly FontRegistration[], keep?: readonly GlyphFontKey[]) => Promise<void>,
  source: FontBytesSource,
): (q: Q) => Promise<R> {
  return async (q) => {
    try {
      return await send(q);
    } catch (e) {
      const keys = unknownFonts(e);
      if (keys === null) throw e;
      const fonts = keys.map((key): FontRegistration => {
        const bytes = source.bytes(key);
        if (bytes === null) throw new MissingAssetError(`글꼴 바이트가 없어 엔진에 등록하지 못했습니다: ${key}`);
        return { key, bytes };
      });
      // 다시 보낼 요청이 가리키는 이미 등록된 열쇠도 넣는 동안 함께 고정한다 — 묶음이 그것을 LRU 로 잊게 하지 못한다(재검토 N2)
      const held = e instanceof EngineError ? [...new Set((e.held ?? []).filter(isGlyphFontKey))].filter((k) => !keys.includes(k)) : [];
      await register(fonts, held.length > 0 ? held : undefined);
      return send(q);
    }
  };
}
