// 5단계 B3 과제 17 r3(스펙 9.1 ③ — D19): 목적지 이름을 바꾼 문서에서 링크·책갈피의 목적지 쪽이 저장 전(적용만 한 결과)과 같은지 PDF.js 로 따로 본다.
// PDF.js(legacy, Node)의 getOutline·getAnnotations(Link 의 dest — GoTo 동작의 /D 도 dest 로 준다)·getDestination·getPageIndex 를 쓴다.
// 책갈피는 제목으로 짝짓는다(지운 책갈피는 짝이 없어 판정하지 않고 센다). 제목·이름은 이 파일 밖으로 내지 않는다 — 보고에는 차례 번호와 쪽만(GC29).
// 못 보는 길(고침 1 M6 — PDF.js 가 주지 않음): 동작의 /Next 사슬, /OpenAction, /AA, 위젯 동작의 목적지. 그 길은 단위 시험(R68 등)이 본다.
// 판정 수(judged)는 이름 목적지만 센다(쪽 배열 목적지는 이름 바꾸기와 무관 — 견주기는 하되 세지 않는다).
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

/** dest(이름 문자열 또는 배열) → 쪽 번호(0부터). 풀리지 않으면 null */
async function pageOf(pdf, dest) {
  try {
    const arr = typeof dest === "string" ? await pdf.getDestination(dest) : dest;
    if (!Array.isArray(arr) || arr.length === 0) return null;
    return Number.isInteger(arr[0]) ? arr[0] : await pdf.getPageIndex(arr[0]);
  } catch {
    return null;
  }
}

/** 문서의 책갈피(깊이 우선)와 링크(쪽 차례): [{ key(짝짓기 — 밖으로 내지 않음), id(보고용), page }] */
export async function destTargets(bytes, password) {
  const task = getDocument({ data: bytes.slice(), verbosity: 0, ...(password ? { password } : {}) });
  try {
    const pdf = await task.promise;
    const items = [];
    const walk = async (list, path) => {
      for (const [i, it] of (list ?? []).entries()) {
        if (it.dest) items.push({ key: `o:${it.title}`, id: `책갈피 ${path}${i + 1}`, named: typeof it.dest === "string", page: await pageOf(pdf, it.dest) });
        await walk(it.items, `${path}${i + 1}.`);
      }
    };
    await walk(await pdf.getOutline(), "");
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const links = (await page.getAnnotations()).filter((a) => a.subtype === "Link" && a.dest);
      for (const [i, a] of links.entries()) items.push({ key: `l:${p}:${a.rect.map((v) => v.toFixed(2)).join(",")}`, id: `${p}쪽 링크 ${i + 1}`, named: typeof a.dest === "string", page: await pageOf(pdf, a.dest) });
      page.cleanup();
    }
    return items;
  } finally {
    await task.destroy();
  }
}

/**
 * 저장 전(before)·지우기를 켠 저장(after)의 목적지를 짝지어 r3 의 대상: [{ id, before, after }]. 같은 열쇠가 여럿이면 나온 차례로 짝짓는다.
 * after 에 짝이 없는 것(지운 책갈피·주석)은 대상이 아니고 gone 으로 센다
 */
export function pairDests(before, after) {
  const pool = new Map();
  for (const x of after) pool.set(x.key, [...(pool.get(x.key) ?? []), x]);
  const items = [];
  let gone = 0;
  for (const b of before) {
    const a = pool.get(b.key)?.shift();
    if (a === undefined) gone++;
    else items.push({ id: b.id, named: b.named, before: b.page, after: a.page });
  }
  return { items, gone };
}
