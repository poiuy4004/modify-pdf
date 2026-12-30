// 5단계 B2 과제 1b: Chrome 대조용 모듈 워커(개발 서버가 TS 를 바꿔 내준다 — 앱 번들에 들지 않는다).
// 받은 한 쪽 PDF(decode-record 가 쓴 decode-input/*.pdf — 원래 그림 하나를 쪽 전체에 그린 것)마다 그림을 꺼내 엔진과 같은
// 기록 전용 decodeImageForRecord 로 풀고(같은 출처 wasm — 엔진 워커가 쓸 환경과 같다) 표본 SHA-256 을 돌려준다. node(JS 대체) 기록의 해시와 견준다.
// 끝에 이 워커가 받은 자원 중 .wasm·대체 js 이름을 함께 돌려준다(wasm 을 실제로 받았는지).
import { PDFDict, PDFDocument, PDFName, PDFRawStream } from "@cantoo/pdf-lib";
import { PDFJS_ASSET_URLS } from "../../src/core/asset-urls.ts";
import { decodeImageForRecord } from "../../src/engine/image-decode.ts";
import { imageFactsOf } from "../../src/engine/image-facts.ts";

interface Item { readonly doc: string; readonly ref: string; readonly input: string }
const scope = self as unknown as { location: Location; postMessage(m: unknown): void; onmessage: ((e: MessageEvent) => void) | null };
const env = { wasmUrl: new URL(PDFJS_ASSET_URLS.wasmUrl, scope.location.href).href, useWasm: true };

const hex = (b: ArrayBuffer): string => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");

async function one(item: Item, base: string) {
  const t0 = performance.now();
  try {
    const bytes = new Uint8Array(await (await fetch(`${base}${encodeURIComponent(item.input)}`)).arrayBuffer());
    const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
    const res = pdf.getPage(0).node.Resources();
    const xo = res?.lookup(PDFName.of("XObject"), PDFDict);
    const stream = xo?.lookup(PDFName.of("Im0"));
    if (!(stream instanceof PDFRawStream)) throw new Error("Im0 날스트림이 없음");
    const f = imageFactsOf(pdf.context, stream.dict);
    if (!f.ok) throw new Error(`사실: ${f.reason}`);
    const r = await decodeImageForRecord(env, f.facts, stream.contents, null);
    if (!r.ok) return { ...item, ok: false, error: `${r.reason}: ${r.detail}`, ms: performance.now() - t0 };
    const digest = await crypto.subtle.digest("SHA-256", r.image.samples.slice().buffer);
    return { ...item, ok: true, sampleSha256: hex(digest), ms: Math.round((performance.now() - t0) * 10) / 10 };
  } catch (e) {
    return { ...item, ok: false, error: e instanceof Error ? e.message : String(e), ms: performance.now() - t0 };
  }
}

scope.onmessage = async (e: MessageEvent) => {
  const { items, base } = e.data as { items: Item[]; base: string };
  const results = [];
  for (const item of items) results.push(await one(item, base));
  const resources = performance.getEntriesByType("resource").map((r) => r.name).filter((n) => /\.wasm$|nowasm_fallback/.test(n));
  scope.postMessage({ env, results, resources });
};
