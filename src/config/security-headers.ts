// 보안 정책의 한 곳 정의. 빌드 index.html 의 meta CSP(vite.config.ts), vite preview 의 응답 헤더(vite.config.ts),
// 배포 응답 헤더(vercel.json — scripts/write-vercel-json.mjs 가 이 모듈로 만든다)가 모두 여기서 나온다.
// 왜 헤더도 필요한가: meta CSP 는 같은 출처 스크립트로 만든 워커(엔진 워커·PDF.js 워커)에 상속되지 않고
// 워커는 자기 응답 헤더의 CSP 를 따른다. 또 frame-ancestors 는 meta 로 걸 수 없다.

// 지시어마다 왜 있는지(2026-12-07 preview 에서 하나씩 빼 보고 확인 — docs/verification/stage1.md 3절):
// - worker-src 는 두지 않는다: 두 워커 모두 같은 출처 파일이라 script-src 'self' 로 충분하다(PDF.js 가 blob: 워커를 만드는 것은
//   workerSrc 가 다른 출처일 때뿐).
// - font-src 는 두지 않는다(default-src 'self'): PDF.js 는 FontFace API 에 글꼴 바이트를 직접 주고, data: @font-face 규칙은
//   FontFace API 가 없는 브라우저에서만 쓴다.
// - style-src 에 'unsafe-inline' 을 두지 않는다: React 의 style 속성과 PDF.js 글자층의 element.style 은 CSSOM 이라 CSP 가
//   막지 않는다. 앱에는 <style> 요소·HTML style 속성이 없다.
// - img-src data: 는 index.html 의 빈 파비콘(<link rel="icon" href="data:,">, 파비콘 요청을 막으려고 둔 것) 때문이다.
const DIRECTIVES = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'", // PDF.js 의 wasm 디코더(JPX·JBIG2·색 관리, 워커 안). 빼면 위반 없이 JS 대체 디코더로 조용히 내려간다
  "style-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'", // 파일을 다른 출처로 보내지 못하게 한다(스펙 3.5)
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
];

/** 빌드 index.html 의 meta 에 넣는 CSP */
export const META_CSP: string = DIRECTIVES.join("; ");

/** 응답 헤더 CSP: meta 와 같고 frame-ancestors 만 더한다 */
export const HEADER_CSP: string = `${META_CSP}; frame-ancestors 'none'`;

/** 모든 응답에 붙이는 보안 헤더 */
export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "Content-Security-Policy": HEADER_CSP,
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Cross-Origin-Opener-Policy": "same-origin",
  // 쓰지 않는 강력한 기능을 끈다. Chrome 이 모르는 기능 이름은 콘솔 경고를 내므로 널리 알려진 것만 적는다
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  "X-Frame-Options": "DENY",
};

interface VercelHeaderRule {
  source: string;
  headers: { key: string; value: string }[];
}

const cache = (value: string): { key: string; value: string }[] => [{ key: "Cache-Control", value }];

/**
 * vercel.json 내용. 형식(headers 배열의 source·headers[key,value], $schema)은 Vercel 문서
 * (project-configuration/vercel-json, context7 /websites/vercel)로 확인했다.
 * - /assets/* 는 파일 이름에 내용 해시가 붙으므로 1년 immutable.
 * - /fonts/* 도 1년 immutable: 글꼴 파일 이름에 sha256 앞 8자리가 있어 내용이 바뀌면 이름이 바뀌고, 앱은 받은 바이트의 sha256 을
 *   견주며(src/app/font-io.ts), Cache API 이름에 판 번호가 있다(FONT_CACHE_NAME "modifypdf-fonts-v1"). 글꼴을 바꾸는 절차는 docs/fonts.md.
 * - index.html 과 /pdfjs/*(이름에 해시 없음 — pdfjs-dist 버전을 올리면 내용이 바뀐다)는 매번 다시 확인(no-cache).
 * - 단일 페이지라 경로 재작성(rewrites)은 두지 않는다: 앱은 / 하나만 쓴다.
 */
export function vercelConfig(): { $schema: string; headers: VercelHeaderRule[] } {
  return {
    $schema: "https://openapi.vercel.sh/vercel.json",
    headers: [
      { source: "/(.*)", headers: Object.entries(SECURITY_HEADERS).map(([key, value]) => ({ key, value })) },
      { source: "/assets/(.*)", headers: cache("public, max-age=31536000, immutable") },
      { source: "/fonts/(.*)", headers: cache("public, max-age=31536000, immutable") },
      { source: "/", headers: cache("no-cache") },
      { source: "/index.html", headers: cache("no-cache") },
      { source: "/pdfjs/(.*)", headers: cache("no-cache") },
    ],
  };
}
