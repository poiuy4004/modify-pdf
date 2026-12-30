// 덧그리기 층의 그림을 화면 크기로 줄인 비트맵(최종 검토 B.M1).
// 원본(최대 1,600만 화소)을 덧그리기 캔버스에 곧바로 drawImage 하면 한 장에 15~30ms 가 주 스레드에서 들고, 그림 10장을 한 번에 넣으면
// 180ms 넘는 긴 작업 하나가 된다. 그래서 캔버스 크기로 줄인 비트맵을 createImageBitmap 의 resizeWidth·resizeHeight·resizeQuality 로
// 비동기로 만들어 두고 그것을 그린다(작은 비트맵 그리기는 수 ms 안). 자리·크기는 캔버스가 정하므로 화면 = 저장 규칙과 무관하다.
//  - best: 지금 쓸 수 있는 것. 같은 크기면 exact, 다른 크기만 있으면 그중 큰 것(늘려 그린다 — 끄는 동안 잠깐 흐릴 뿐), 없으면 null
//    (부르는 쪽은 그 자리에 스켈레톤을 보인다 — 빈 자리이고 골격(상자)을 안다).
//  - request: 그 크기를 만든다. 한 원본에 한 번에 하나만 돌고, 도는 동안 들어온 요청은 마지막 크기만 남긴다(끄는 동안 프레임마다 만들지 않는다).
//  - 한 원본에 둘까지 둔다(밀려난 것은 close). 원본은 WeakMap 열쇠다.
//  - drop: 창고가 원본을 놓을 때(asset-store.ts onClose — App 이 잇는다) 그 원본의 줄인 사본을 곧바로 닫고 잊는다. 가비지 수집을 기다리면
//    줄인 비트맵의 메모리가 원본이 닫힌 뒤에도 남는다(3단계가 넘긴 지적, 4단계 A 과제 16). 줄이는 중이던 것은 끝난 뒤 닫는다.
export interface Sized {
  readonly width: number;
  readonly height: number;
  close(): void;
}

export type Resize<B> = (source: B, width: number, height: number) => Promise<B>;

interface Entry<B> {
  /** 크기 열쇠 → 줄인 것(넣은 차례 — 앞이 오래된 것) */
  readonly sizes: Map<string, B>;
  wanted: string | null;
  running: Promise<void> | null;
  /** drop 됐다 — 도는 줄이기가 끝나면 그 결과를 닫고 멈춘다 */
  dropped: boolean;
}

/** 한 원본에 남기는 줄인 비트맵 수 */
const KEEP_PER_SOURCE = 2;

const keyOf = (w: number, h: number): string => `${w}x${h}`;

export interface SketchBitmaps<B> {
  best(source: B, width: number, height: number): { readonly image: B; readonly exact: boolean } | null;
  request(source: B, width: number, height: number): Promise<void>;
  /** 그 원본의 줄인 사본을 닫고 잊는다(없으면 아무 일도 없다). 원본은 닫지 않는다 */
  drop(source: B): void;
}

/** 한 원본에 남길 줄인 것을 넣고, 넘치면 오래된 것부터 닫는다 */
function keep<B extends Sized>(e: Entry<B>, key: string, image: B): void {
  e.sizes.set(key, image);
  for (const [k, old] of e.sizes) {
    if (e.sizes.size <= KEEP_PER_SOURCE) break;
    e.sizes.delete(k);
    old.close();
  }
}

/** 줄이기 고리: 마지막으로 바란 크기를 하나씩 만든다. drop 되면 끝난 결과를 닫고 멈춘다 */
async function runResizes<B extends Sized>(resize: Resize<B>, source: B, e: Entry<B>): Promise<void> {
  for (;;) {
    const key = e.wanted;
    // 고를 것이 없으면 같은 차례에 running 을 비운다(사이에 들어온 요청이 끝난 약속을 받지 않게)
    if (key === null) return void (e.running = null);
    e.wanted = null;
    if (e.sizes.has(key)) continue;
    const [w, h] = key.split("x").map(Number) as [number, number];
    let image: B;
    try {
      image = await resize(source, w, h);
    } catch {
      continue; // 원본이 이미 닫혔다(창고가 놓음) — 그릴 일도 없다
    }
    if (e.dropped) {
      image.close();
      return void (e.running = null);
    }
    keep(e, key, image);
  }
}

/** 지금 쓸 수 있는 것: 같은 크기면 exact, 아니면 가장 큰 것 */
function bestOf<B extends Sized>(e: Entry<B> | undefined, width: number, height: number): { readonly image: B; readonly exact: boolean } | null {
  if (e === undefined || e.sizes.size === 0) return null;
  const exact = e.sizes.get(keyOf(width, height));
  if (exact !== undefined) return { image: exact, exact: true };
  let big: B | null = null;
  for (const b of e.sizes.values()) if (big === null || b.width * b.height > big.width * big.height) big = b;
  return big === null ? null : { image: big, exact: false };
}

/** 원본의 줄인 사본을 닫고 잊는다. 도는 줄이기는 끝난 뒤 그 결과를 닫는다(dropped) */
function dropEntry<B extends Sized & object>(entries: WeakMap<B, Entry<B>>, source: B): void {
  const e = entries.get(source);
  if (e === undefined) return;
  entries.delete(source);
  e.dropped = true;
  e.wanted = null;
  for (const image of e.sizes.values()) image.close();
  e.sizes.clear();
}

export function createSketchBitmaps<B extends Sized & object>(resize: Resize<B>): SketchBitmaps<B> {
  const entries = new WeakMap<B, Entry<B>>();
  return {
    best: (source, width, height) => bestOf(entries.get(source), width, height),
    request(source, width, height) {
      let e = entries.get(source);
      if (e === undefined) entries.set(source, (e = { sizes: new Map(), wanted: null, running: null, dropped: false }));
      const key = keyOf(width, height);
      if (e.sizes.has(key) && e.running === null) return Promise.resolve();
      e.wanted = key;
      e.running ??= runResizes(resize, source, e);
      return e.running;
    },
    drop: (source) => dropEntry(entries, source),
  };
}

/**
 * 그림 창고가 원본을 닫기 직전에 그 원본의 줄인 사본을 놓게 잇는다(asset-store.ts onClose — app 층이 ui 를 가져오지 않게 App 이 이것으로 잇는다).
 * 돌려준 함수로 푼다
 */
export function followStoreCloses<B extends Sized & object>(store: { onClose(listener: (bitmap: B) => void): () => void }, bitmaps: Pick<SketchBitmaps<B>, "drop">): () => void {
  return store.onClose((bitmap) => bitmaps.drop(bitmap));
}

/** 브라우저의 줄이기(createImageBitmap — 주 스레드를 막지 않는 비동기 길) */
export const sketchBitmaps: SketchBitmaps<ImageBitmap> = createSketchBitmaps<ImageBitmap>((source, width, height) =>
  createImageBitmap(source, { resizeWidth: width, resizeHeight: height, resizeQuality: "high" }));
