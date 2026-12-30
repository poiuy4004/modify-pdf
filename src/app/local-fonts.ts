// 이 PC 의 글꼴(4단계 C D22, 스펙 7.1-3): 사용자가 누른 그 처리기 안에서 window.queryLocalFonts() 를 거르기 없이 불러 메타데이터만 받고,
// 이름이 D16 의 접기로 맞는 얼굴만 돌려준다(바이트는 고른 뒤 read() 로 — FontData.blob()).
// 실제 Chrome 159 확인(과제 10 Step 0, 보고서): 권한 "prompt" 에서 활성화 없이 부르면 SecurityError("User activation is required."), 권한을
// 준 뒤에는 활성화 없이도 된다. 권한이 거절이면 던지지 않고 **빈 배열**을 준다(MDN 은 NotAllowedError) — 그래서 빈 결과면 권한 상태를 물어
// 거절과 "없음"을 가른다. macOS 의 모음(.ttc) 파일의 얼굴도 blob() 은 그 얼굴 하나의 SFNT(true·OTTO·0x00010000)를 주었다(ttcf 0/70).
// 모음 전체가 오면(앞 4바이트 ttcf) 흐름의 살피기가 PS 이름으로 얼굴을 고른다.
// window.queryLocalFonts·FontData 는 TS 기본 DOM 타입에 없어 아래에 좁은 꼴을 둔다(MDN Window.queryLocalFonts·FontData 확인).
import { foldName, sameFontName } from "../core/font-name-fold.ts";
import { FONT_FILE_MAX_BYTES } from "../core/glyph-font-limits.ts";

/** MDN FontData 의 쓰는 부분 */
export interface FontDataLike {
  readonly postscriptName: string;
  readonly fullName: string;
  readonly family: string;
  readonly style: string;
  blob(): Promise<Blob>;
}
export interface LocalFace { readonly postscriptName: string; readonly fullName: string; readonly family: string; readonly style: string; /** 바이트. 상한(FONT_FILE_MAX_BYTES)을 넘으면 읽지 않고 null */ read(): Promise<Uint8Array | null> }
export type LocalFontsResult = { kind: "found"; fonts: readonly LocalFace[] } | { kind: "none" } | { kind: "denied" } | { kind: "unsupported" };

/** 시험이 바꿔 끼우는 창 쪽 */
export interface LocalFontsEnv {
  readonly query: (() => Promise<readonly FontDataLike[]>) | undefined;
  readonly permission: () => Promise<string>;
}

type WindowLike = { queryLocalFonts?: () => Promise<readonly FontDataLike[]> };

function browserEnv(): LocalFontsEnv {
  const w = globalThis as unknown as WindowLike;
  return {
    query: typeof w.queryLocalFonts === "function" ? () => w.queryLocalFonts!() : undefined,
    permission: async () => (await navigator.permissions.query({ name: "local-fonts" as PermissionName })).state,
  };
}

/** 이 PC 글꼴 권한 상태(granted·denied·prompt — 묻지 못하면 "unknown") */
export async function localFontsPermission(env: Pick<LocalFontsEnv, "permission"> = browserEnv()): Promise<string> {
  try {
    return await env.permission();
  } catch {
    return "unknown";
  }
}

export function localFontsAvailable(win: object = globalThis): boolean {
  return typeof (win as WindowLike).queryLocalFonts === "function";
}

const toFace = (d: FontDataLike): LocalFace => ({
  postscriptName: d.postscriptName, fullName: d.fullName, family: d.family, style: d.style,
  read: async () => {
    const blob = await d.blob();
    return blob.size > FONT_FILE_MAX_BYTES ? null : new Uint8Array(await blob.arrayBuffer()); // 시스템에는 100MB 넘는 글꼴도 있다 — 읽기 전에 거른다
  },
});

/** 이름이 맞는 얼굴: 접은 값이 정확히 같은 것(PS·전체 이름)이 있으면 그것만, 없으면 가족 이름 + 꼴 낱말로 맞는 것 */
function matching(baseName: string, all: readonly FontDataLike[]): FontDataLike[] {
  const hits = all.filter((d) => sameFontName(baseName, [d.postscriptName, d.fullName, d.family]));
  const want = foldName(baseName);
  const exact = hits.filter((d) => foldName(d.postscriptName) === want || foldName(d.fullName) === want);
  return exact.length > 0 ? exact : hits;
}

const isRefusal = (e: unknown): boolean => e instanceof DOMException && (e.name === "NotAllowedError" || e.name === "SecurityError");

/** 반드시 사용자 활성화 안에서 부른다 — queryLocalFonts 는 첫 await 앞에서 곧바로 부른다 */
export function findLocalFonts(baseName: string, env: LocalFontsEnv = browserEnv()): Promise<LocalFontsResult> {
  if (env.query === undefined) return Promise.resolve({ kind: "unsupported" });
  let asked: Promise<readonly FontDataLike[]>;
  try {
    asked = env.query();
  } catch (e) {
    asked = Promise.reject(e); // 동기로 던져도 결과(약속)로 — 부르는 쪽이 예외로 터지지 않게
  }
  return (async (): Promise<LocalFontsResult> => {
    let all: readonly FontDataLike[];
    try {
      all = await asked;
    } catch (e) {
      if (isRefusal(e)) return { kind: "denied" };
      throw e;
    }
    if (all.length === 0) return (await env.permission().catch(() => "unknown")) === "denied" ? { kind: "denied" } : { kind: "none" };
    const fonts = matching(baseName, all).map(toFace);
    return fonts.length > 0 ? { kind: "found", fonts } : { kind: "none" };
  })();
}
