// 폼 사본 쓰기(5단계 B2 과제 8b — 계획 D15·D16·D17, 개정 1 C1·I11). 과제 8a 의 계획(FormCallPlan — 호출 내용 기준 패치)을 받아 안쪽부터 만든다:
//  아이 사본 → 이 호출 패치 + 아이 이름 패치(RdF…) + 다시 쓴 그림 패치(RdI…·인라인, 실패한 그리기는 지움)를 합쳐 applyPatches → ctx.flateStream 새 스트림.
//  사전은 허용 목록(FORM_KEPT — Type·Subtype·FormType·BBox·Matrix·Resources·Group·OC·StructParents)만 옮긴다(최종 검토 I2 — 그림 사본 KEPT 와 같은 원칙).
//  자원 사전은 ① 새 이름을 걸 때 ② removedNames 를 뺄 때 ③ 이번 쓰기에서 사본을 뜬 원래 폼·지운(다시 쓴) 원래 그림(gone)을 이름으로 가질 때,
//  그리고 자기 /Resources 가 없는 폼(물려받는 사전의 복제를 자기 것으로 — 8a 검토 연결 7) 일 때 얕게 복제하고, 사본(과 자원을 물려받는 안쪽 —
//  nestedDrawNames)이 그리지 않는 그 이름들을 뺀다(C1-a). 이름 속성 바꿈이 있으면 /Properties 도 복제해 새·원래 이름 둘 다에 대체 글 뺀 복제(I11).
//  부른 쪽(쪽 또는 바깥 사본)의 `Do` 이름은 새 이름으로 바꾸는 패치를 돌려준다.
// 원래 스트림·자원 사전·그림·폼 객체는 고치지 않는다(약속 16-② — 다른 그리기가 그대로 쓴다). 지운 그림의 /Alternates·/OPI·/Metadata 는 쪽과 같이 빼되(M8),
// 쪽 칠하기가 성공한 뒤 writePage 가 goneImages 로 뺀다.
// 패치가 겹치는 등 사본을 안전하게 만들 수 없으면 FormCopyFailed — 부르는 쪽이 그 쪽을 막는다(원래 폼 내용을 지울 자리에 남기지 않는다, 약속 17).
// 구조 트리(MCR /Stm 바꾸기·폼 MCID 대체 글·사본 /StructParents)는 과제 8c 가 swaps·formMcids 로 한다(redact-write-page.ts formSwapsOf → build-structure-swaps.ts) —
// 여기서는 만들어 넘기기만 한다.
import { PDFDict, PDFNumber, PDFRawStream, PDFRef, PDFStream, type PDFContext } from "@cantoo/pdf-lib";
import { addRewrite, emptyRewrite, type RedactRewriteFacts } from "../core/redact-report.ts";
import { subdict } from "./build-resource-graph.ts";
import { iterateContentOps } from "./content-tokens.ts";
import { EngineError } from "./errors.ts";
import { nestedDrawNames } from "./image-edit-names.ts";
import type { GoneImage } from "./image-edit-write.ts";
import { tokenPatch } from "./line-keep-syntax.ts";
import { applyPatches, type Patch } from "./line-patch.ts";
import { N } from "./pdf-name.ts";
import { addPropertyCopiesTo } from "./redact-cleanup.ts";
import type { GoneForm } from "./redact-form-cleanup.ts";
import type { FormCallPlan } from "./redact-form-plan.ts";
import { withDependents } from "./image-edit-masks.ts";
import type { FormCall } from "./redact-form-read.ts";
import { writeImageRewrites, xobjectNamer, type ImageWriteDeps } from "./redact-image-write.ts";
import type { ImageRewrite, RedactPagePlan } from "./redact-page.ts";

/** 구조 트리 MCR /Stm 바꾸기 재료(과제 8c): 쪽 page 에서 원래 폼 from 을 사본 to 로 */
export interface FormSwap { readonly page: PDFRef; readonly from: PDFRef; readonly to: PDFRef }
/** 사본마다 그 쪽, 원래 폼의 /StructParents 열쇠와 ref, 사본, 그 호출에서 손댄 MCID(과제 8c 가 구조 트리 정리에 쓴다) */
export interface FormMcids { readonly page: PDFRef; readonly structParents: number | null; readonly stream: PDFRef | null; readonly copy: PDFRef; readonly mcids: readonly number[] }
export interface FormCopyWrite {
  /** 부른 쪽(쪽) 내용 기준 `Do` 이름 패치 */
  readonly namePatches: readonly Patch[];
  readonly swaps: readonly FormSwap[];
  readonly formMcids: readonly FormMcids[];
  /** 만든 폼 사본 수 */
  readonly copies: number;
  /** 폼 안에서 다시 쓴 그림의 사실·실패한 그리기(그 호출 내용에서 지웠다 — 셈을 통째로 지움으로 옮긴다)·풀개 불러오기 실패·다시 쓴 그림 사본 */
  readonly images: { readonly facts: RedactRewriteFacts; readonly failed: readonly ImageRewrite[]; readonly loaderFailed: boolean; readonly copies: readonly PDFRef[] };
  /** 폼 안에서 그리기를 지운(다시 쓴) 원래 그림 객체 — 문서 전체 이름 정리·남은 수 셈 */
  readonly goneImages: readonly GoneImage[];
  /** 사본을 뜬 원래 폼 — 둘째 걸음(dropGoneForms)·formObjectsKept */
  readonly goneForms: readonly GoneForm[];
}

/** 사본을 안전하게 만들 수 없다(패치 겹침·범위 밖 — 쪽을 막는다) */
export class FormCopyFailed extends Error {}

let faultAt: number | null = null;
/** 시험 전용: 이 쓰기에서 at 번째(0부터) 사본을 만들 때 패치 겹침처럼 실패시킨다(null 이면 끔 — 8b 검토 M1, 물러섬 주입 시험) */
export function failFormCopyForTest(at: number | null): void {
  faultAt = at;
}

const PREFIX = "RdF";
/**
 * 사본 사전에 원래 사전에서 옮기는 열쇠 — 허용 목록(최종 검토 I2, 그림 사본 KEPT 와 같은 원칙: 다시 그리기에 필요한 열쇠만 옮긴다).
 * 빼는 목록이면 /AF(연관 파일 — 그 내용의 원래 데이터)·/PieceInfo·/Metadata·/PtData·/Measure·/OPI·/Ref·/Name·/LastModified·모르는 열쇠가 남을 수 있었다.
 * - 그리기 뜻: Type·Subtype·FormType·BBox·Matrix·Resources(복제한 자원이 있으면 그것으로 바꾼다)·Group(투명 그룹 — 빼면 섞기 결과가 바뀐다)
 * - /OC: 보이기 여부(빼면 숨던 폼이 보인다), /StructParents: 폼 안 MCID 의 ParentTree 고리(D18 — build-structure-swaps.ts settleFormCopyParents 가 정리)
 * - 부호화 열쇠(Length·Filter·DecodeParms)는 옮기지 않고 새로 적는다. /Ref(참조 XObject)·/OPI 는 그리개가 폼 내용 대신 쓰지 않으므로 빼도 그림이 같다
 */
const FORM_KEPT = ["Type", "Subtype", "FormType", "BBox", "Matrix", "Resources", "Group", "OC", "StructParents"].map((k) => N(k));

/** 쓰는 동안 함께 쓰는 것과 모으는 것 */
interface Env {
  readonly ctx: PDFContext;
  readonly page: PDFRef;
  readonly byId: ReadonlyMap<number, FormCall>;
  readonly images: ImageWriteDeps;
  readonly gone: ReadonlySet<PDFRef>;
  readonly out: {
    swaps: FormSwap[]; formMcids: FormMcids[]; copies: number; facts: RedactRewriteFacts; failed: ImageRewrite[]; loaderFailed: boolean; imageCopies: PDFRef[];
    goneImages: GoneImage[]; goneForms: GoneForm[];
  };
}

const callOf = (env: Env, id: number): FormCall => {
  const c = env.byId.get(id);
  if (c === undefined) throw new EngineError("internal", `폼 사본 계획의 호출 ${id} 가 호출 나무에 없음`);
  return c;
};

/** 자원 사전의 /XObject 에서 names 를 뺀 사본을 건다(없으면 그대로) */
export function dropXObjectNames(ctx: PDFContext, resources: PDFDict, names: readonly string[]): void {
  const sub = subdict(ctx, resources, "XObject");
  if (sub === undefined || names.length === 0) return;
  const copy = sub.clone(ctx);
  for (const n of names) copy.delete(N(n));
  resources.set(N("XObject"), copy);
}

/** 내용이 쪽 수준(그 내용 자신)에서 `Do` 로 부르는 이름 */
function topDrawNames(content: Uint8Array): Set<string> {
  const out = new Set<string>();
  for (const op of iterateContentOps(content)) {
    const last = op.operands[op.operands.length - 1];
    if (op.op === "Do" && last?.kind === "name") out.add(last.value);
  }
  return out;
}

/** 자원 사전 /XObject 에서 이름들이 가리키는 스트림(그림이든 폼이든 — 같은 객체는 하나로) */
function streamsNamed(ctx: PDFContext, resources: PDFDict | undefined, names: readonly string[]): GoneImage[] {
  const sub = subdict(ctx, resources, "XObject");
  const out: GoneImage[] = [];
  for (const name of names) {
    const raw = sub?.get(N(name));
    const stream = ctx.lookup(raw);
    if (stream instanceof PDFStream && !out.some((g) => g.stream === stream)) out.push({ ref: raw instanceof PDFRef ? raw : null, stream });
  }
  return out;
}

/** 사본의 자원 사전: 복제가 필요하면(위 ①②③·물려받음·이름 속성) 복제한 것, 아니면 null(원래 /Resources 를 그대로 가리킨다) */
function copyResources(env: Env, call: FormCall, plan: FormCallPlan): PDFDict | null {
  const holdsGone = subdict(env.ctx, call.resources, "XObject")?.values().some((v) => v instanceof PDFRef && env.gone.has(v)) === true;
  const changes = plan.children.length + plan.rewrites.length + plan.removedNames.length + plan.propertyRenames.length;
  return !call.ownResources || changes > 0 || holdsGone ? addPropertyCopiesTo(env.ctx, call.resources, plan.propertyRenames) : null;
}

/**
 * 복제한 사본 자원에서 사본이 그리지 않는 이름을 뺀다: removedNames 와 gone 을 가리키는 이름 가운데 패치한 내용(bytes)의 `Do`·안쪽에서 되짚는 이름이 아닌 것.
 * 안쪽을 읽지 못하면(nested null) 빼지 않는다(남기는 쪽 — 원래 객체는 formObjectsKept·imageObjectsKept 로 알린다, B1 의 이름 규칙과 같다)
 */
function dropUnused(env: Env, res: PDFDict, removedNames: readonly string[], bytes: Uint8Array): void {
  const sub = subdict(env.ctx, res, "XObject");
  if (sub === undefined) return;
  const candidates = new Set(removedNames);
  for (const [k, v] of sub.entries()) if (v instanceof PDFRef && env.gone.has(v)) candidates.add(k.decodeText());
  if (candidates.size === 0) return;
  const nested = nestedDrawNames(env.ctx, bytes, res);
  if (nested === null) return;
  const drawn = topDrawNames(bytes);
  dropXObjectNames(env.ctx, res, [...candidates].filter((n) => !drawn.has(n) && !nested.has(n)));
}

/** 폼 안의 다시 쓸 그리기를 사본 자원(res)에 쓰고, 그 호출 내용 기준 패치(다시 쓴 그리기 + 실패한 그리기 지움 — 6b I1 과 같은 물러섬)를 준다 */
async function imagesIn(env: Env, call: FormCall, res: PDFDict, rewrites: readonly ImageRewrite[]): Promise<Patch[]> {
  const w = await writeImageRewrites(env.ctx, { resources: res, content: call.content }, rewrites, env.images);
  const o = env.out;
  o.facts = addRewrite(o.facts, w.facts);
  o.failed.push(...w.failed);
  o.loaderFailed ||= w.loaderFailed;
  for (const s of w.swaps) if (!o.imageCopies.includes(s.to)) o.imageCopies.push(s.to);
  return [...w.patches, ...w.failed.map((r) => tokenPatch(call.content, r.draw[0], r.draw[1], ""))];
}

/** 사본 스트림을 만든다(새 사전에 FORM_KEPT 만 옮기고, 복제한 자원이 있으면 건다) */
function writeCopy(ctx: PDFContext, call: FormCall, bytes: Uint8Array, res: PDFDict | null): PDFRef {
  const dict = PDFDict.withContext(ctx);
  for (const k of FORM_KEPT) {
    const v = call.stream.dict.get(k);
    if (v !== undefined) dict.set(k, v);
  }
  if (res !== null) dict.set(N("Resources"), res);
  dict.set(N("Filter"), N("FlateDecode"));
  return ctx.register(PDFRawStream.of(dict, ctx.flateStream(bytes).getContents()));
}

/** 만든 사본을 적는다: 구조 재료(swap·MCID), 원래 폼, 폼 안에서 지운 원래 그림(대체 판 빼기) */
function record(env: Env, call: FormCall, plan: FormCallPlan, copy: PDFRef): void {
  const o = env.out;
  o.copies++;
  if (call.ref !== null) o.swaps.push({ page: env.page, from: call.ref, to: copy });
  const sp = env.ctx.lookup(call.stream.dict.get(N("StructParents")));
  o.formMcids.push({ page: env.page, structParents: sp instanceof PDFNumber ? sp.asNumber() : null, stream: call.ref, copy, mcids: plan.touchedMcids });
  o.goneForms.push({ stream: call.stream, ref: call.ref });
  // 딸린 자료(/Alternates·/OPI·/Metadata) 빼기는 쪽 칠하기가 성공한 뒤 writePage 가 한다(뒤의 사본이 실패해 쪽이 막히면 원래 그림을 그대로 둔다 — 8b 검토 M1)
  const images = streamsNamed(env.ctx, call.resources, plan.removedImageNames);
  for (const g of images) if (!o.goneImages.some((x) => x.stream === g.stream)) o.goneImages.push(g);
}

/** 호출 하나의 사본(안쪽부터 — 아이 사본을 먼저 만들어 이 사본 자원에 RdF 이름으로 건다) */
async function copyCall(env: Env, call: FormCall, plan: FormCallPlan): Promise<PDFRef> {
  const res = copyResources(env, call, plan);
  const patches: Patch[] = [...plan.patches];
  if (plan.children.length > 0 || plan.rewrites.length > 0) {
    if (res === null) throw new EngineError("internal", "새 이름을 걸 폼 사본 자원이 없음");
    const nameOf = xobjectNamer(env.ctx, res, PREFIX);
    for (const kid of plan.children) {
      const kc = callOf(env, kid.call);
      patches.push(tokenPatch(call.content, kc.nameAt[0], kc.nameAt[1], `/${nameOf(await copyCall(env, kc, kid))}`));
    }
    patches.push(...(await imagesIn(env, call, res, plan.rewrites)));
  }
  if (faultAt !== null && env.out.copies === faultAt) throw new RangeError("시험 주입: 폼 사본 실패");
  const bytes = applyPatches(call.content, patches); // 겹치면 RangeError → FormCopyFailed
  if (res !== null) dropUnused(env, res, plan.removedNames, bytes);
  const copy = writeCopy(env.ctx, call, bytes, res);
  record(env, call, plan, copy);
  return copy;
}

/**
 * 폼 사본들을 쓴다(D15). owner = 부른 쪽(쪽 ref·쪽 내용·호출 나무), plans = 사본이 필요한 쪽 수준 호출의 계획, parentResources = 이미 그 쪽만의
 * 자원 사본(새 이름 RdF 를 건다), gone = 이번 쓰기에서 사본을 뜬 원래 폼·지운(다시 쓴) 원래 그림 ref(자원 복제 규칙 ③)
 */
export async function writeFormCopies(
  ctx: PDFContext,
  owner: { readonly page: PDFRef; readonly content: Uint8Array; readonly calls: readonly FormCall[] },
  plans: readonly FormCallPlan[],
  parentResources: PDFDict,
  images: ImageWriteDeps,
  gone: ReadonlySet<PDFRef>,
): Promise<FormCopyWrite> {
  const out: Env["out"] = { swaps: [], formMcids: [], copies: 0, facts: emptyRewrite(), failed: [], loaderFailed: false, imageCopies: [], goneImages: [], goneForms: [] };
  const env: Env = { ctx, page: owner.page, byId: new Map(owner.calls.map((c) => [c.id, c])), images, gone, out };
  const nameOf = xobjectNamer(ctx, parentResources, PREFIX);
  const namePatches: Patch[] = [];
  try {
    for (const plan of plans) {
      const call = callOf(env, plan.call);
      namePatches.push(tokenPatch(owner.content, call.nameAt[0], call.nameAt[1], `/${nameOf(await copyCall(env, call, plan))}`));
    }
  } catch (e) {
    if (e instanceof RangeError) throw new FormCopyFailed(e.message);
    throw e;
  }
  const { swaps, formMcids, copies, facts, failed, loaderFailed, imageCopies, goneImages, goneForms } = out;
  return { namePatches, swaps, formMcids, copies, images: { facts: { ...facts, formCopies: facts.formCopies + copies }, failed, loaderFailed, copies: imageCopies }, goneImages, goneForms };
}

/** 계획의 사본 호출들(안쪽까지) */
function* copiedPlans(plans: readonly FormCallPlan[]): Generator<FormCallPlan> {
  for (const p of plans) {
    yield p;
    yield* copiedPlans(p.children);
  }
}

/** 이번 쪽 쓰기의 gone(자원 복제 규칙 ③): 사본을 뜰 원래 폼 + 쪽·폼 안에서 지운(다시 쓴) 원래 그림의 ref */
function goneRefs(ctx: PDFContext, plan: RedactPagePlan, pageResources: PDFDict | undefined, byId: ReadonlyMap<number, FormCall>): Set<PDFRef> {
  const out = new Set<PDFRef>();
  // 지운(다시 쓴) 그림의 딸린 그림도 든다 — 사본 자원에서 그것을 가리키는 그리지 않는 이름을 뺀다(과제 12 앞 고침 — image-edit-masks.ts)
  // 깊이 상한 밖(overflow)은 빼지 않는다 — 남기고 남은 수에 센다(재검토 N5)
  const add = (gs: readonly GoneImage[]) => withDependents(ctx, gs).forEach((g) => g.ref !== null && g.overflow !== true && out.add(g.ref));
  add(streamsNamed(ctx, pageResources, plan.removedImageNames));
  for (const p of copiedPlans(plan.forms)) {
    const call = byId.get(p.call);
    if (call?.ref != null) out.add(call.ref);
    add(streamsNamed(ctx, call?.resources, p.removedImageNames));
  }
  return out;
}

/**
 * 쪽 자원 사본에서 더 그리지 않는 원래 폼 이름(D17 — 8a 검토 연결 3): 사본으로 바꾼 쪽 수준 호출의 이름 가운데 사본으로 바꾸지 않은 쪽 수준 호출이 쓰지 않고,
 * 쪽의 폼·Type3 글리프 안에서 쪽 자원으로 되짚지도 않는 것(nestedDrawNames — 읽지 못하면 아무것도 빼지 않는다)
 */
function goneFormNames(ctx: PDFContext, plan: RedactPagePlan, content: Uint8Array, resources: PDFDict | undefined): string[] {
  const copied = new Set(plan.forms.map((p) => p.call));
  const top = plan.formCalls.filter((c) => c.parent === 0);
  const kept = new Set(top.filter((c) => !copied.has(c.id)).map((c) => c.name));
  const nested = nestedDrawNames(ctx, content, resources);
  if (nested === null) return [];
  return [...new Set(top.filter((c) => copied.has(c.id)).map((c) => c.name))].filter((n) => !kept.has(n) && !nested.has(n));
}

/**
 * 쪽 하나의 폼 사본(writePage 가 부른다 — 사본이 필요 없으면 null): gone 셈 → 사본 쓰기(새 이름은 쪽 자원 사본 resources 에) → 쪽 자원 사본에서
 * 더 그리지 않는 원래 폼 이름 빼기. input = 계획에 쓴 쪽 내용·원래 쪽 자원(이름 자리와 되짚는 이름을 그것으로 본다)
 */
export async function writePageForms(
  ctx: PDFContext, page: PDFRef, input: { readonly content: Uint8Array; readonly resources: PDFDict | undefined }, plan: RedactPagePlan, resources: PDFDict, images: ImageWriteDeps,
): Promise<FormCopyWrite | null> {
  if (plan.forms.length === 0) return null;
  const byId = new Map(plan.formCalls.map((c) => [c.id, c]));
  const w = await writeFormCopies(ctx, { page, content: input.content, calls: plan.formCalls }, plan.forms, resources, images, goneRefs(ctx, plan, input.resources, byId));
  dropXObjectNames(ctx, resources, goneFormNames(ctx, plan, input.content, input.resources));
  return w;
}
