// 오류 값 가르기(최종 검토 A.m6 — font-io·image-intake·useSignatureUpload 가 따로 두던 것을 한 곳에)

/** 취소(AbortController·read-file 의 AbortError)인가 */
export const isAbort = (e: unknown): boolean => e instanceof DOMException && e.name === "AbortError";

/** 오류의 글(비었으면 값을 글로) */
export const messageOf = (e: unknown): string => (e instanceof Error && e.message !== "" ? e.message : String(e));
