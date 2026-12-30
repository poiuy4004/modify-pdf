// 시험 전용: 암호 안전망을 피하려고 꾸민 암호 문서(최종 수정 재검토 R2-1 의 V0~V9·V3r·W1~W5·X0·X1)를 바이트로 만든다.
// 기준 문서는 ko-nanumgothic.pdf 에 pdf-lib 로 AES-256 을 건 것이다. V 는 권한 암호만(빈 열기 암호), W 는 열기 암호 test1234.
// 「숨김」= Encrypt 사전 객체를 다른 스트림 본문 안에 넣고 머리를 `N%c\n0 obj` 로 써서, 파일을 차례로 읽는 pdf-lib 와
// 글자 패턴으로 찾는 findEncryptDict 는 못 읽고, 교차 참조 표를 따라가는 PDF.js·poppler 는 읽게 한 것.
import { PDFDocument } from "@cantoo/pdf-lib";
import { encryptFixture, readFixture } from "./fixtures.ts";

/** 한 바이트 = 한 글자(ISO-8859-1). TextDecoder("latin1") 는 windows-1252 라 0x80~0x9F 를 바꾸므로 쓰지 않는다 */
export const bytesToText = (b: Uint8Array): string => {
  let s = "";
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return s;
};
export const textToBytes = (s: string): Uint8Array => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);

export const OPEN_PASSWORD = "test1234";

/** 교차 참조 표로 저장한 AES-256 암호 문서(객체 스트림 없음) */
async function encryptedTableDoc(userPassword: string): Promise<Uint8Array> {
  const doc = await PDFDocument.load(readFixture("ko-nanumgothic.pdf"), { updateMetadata: false });
  doc.encrypt({ userPassword, ownerPassword: "owner-5678" });
  return doc.save({ rewrite: true, useObjectStreams: false });
}

interface Parsed {
  head: string;
  objects: Map<number, string>;
  trailer: string;
  encryptRef: number;
  root: string;
  size: number;
}

function parseTableDoc(bytes: Uint8Array): Parsed {
  const text = bytesToText(bytes);
  const xrefAt = Number(/startxref\s+(\d+)/.exec(text.slice(text.lastIndexOf("startxref")))?.[1]);
  const section = /^xref\s+0\s+(\d+)\s+/.exec(text.slice(xrefAt));
  if (section === null) throw new Error("교차 참조 표가 아닙니다");
  const size = Number(section[1]);
  const entriesAt = xrefAt + section[0].length;
  const offsets: Array<[number, number]> = [];
  for (let n = 0; n < size; n++) {
    const m = /^(\d{10}) (\d{5}) ([nf])/.exec(text.slice(entriesAt + n * 20, entriesAt + n * 20 + 20));
    if (m?.[3] === "n") offsets.push([n, Number(m[1])]);
  }
  offsets.sort((a, b) => a[1] - b[1]);
  const objects = new Map<number, string>();
  offsets.forEach(([n, at], k) => objects.set(n, text.slice(at, offsets[k + 1]?.[1] ?? xrefAt)));
  const trailerAt = text.indexOf("trailer", xrefAt);
  const trailer = text.slice(trailerAt + "trailer".length, text.indexOf("startxref", trailerAt)).trim();
  const encryptRef = Number(/\/Encrypt (\d+) 0 R/.exec(trailer)?.[1]);
  const root = /\/Root (\d+ \d+ R)/.exec(trailer)?.[1] ?? "";
  return { head: text.slice(0, offsets[0]?.[1] ?? 0), objects, trailer, encryptRef, root, size };
}

interface Variant {
  /** Encrypt 사전 객체를 숨기는가 */
  hide: boolean;
  /** 트레일러의 `/Encrypt N 0 R` 을 바꿀 글(N 자리는 {N}) */
  entry: string;
  /** 끝에 Encrypt 없는 가짜 트레일러를 붙이는가 */
  fakeTrailer: boolean;
}

function rebuild(p: Parsed, v: Variant): Uint8Array {
  const E = p.encryptRef;
  let out = p.head;
  const offsets = new Map<number, number>();
  for (const [n, body] of p.objects) {
    if (v.hide && n === E) continue;
    offsets.set(n, out.length);
    out += body.endsWith("\n") ? body : `${body}\n`;
  }
  let size = p.size;
  if (v.hide) {
    const dict = /obj\s*([\s\S]*?)\s*endobj/.exec(p.objects.get(E) ?? "")?.[1] ?? "";
    const inner = `${E}%c\n0 obj\n${dict}\nendobj`;
    const M = size++;
    offsets.set(M, out.length);
    const before = `${M} 0 obj\n<< /Length ${inner.length} >>\nstream\n`;
    offsets.set(E, out.length + before.length);
    out += `${before}${inner}\nendstream\nendobj\n`;
  }
  const xrefAt = out.length;
  out += `xref\n0 ${size}\n`;
  for (let n = 0; n < size; n++) {
    const at = offsets.get(n);
    out += at === undefined ? `0000000000 65535 f \n` : `${String(at).padStart(10, "0")} 00000 n \n`;
  }
  const trailer = p.trailer
    .replace(/\/Size \d+/, `/Size ${size}`)
    .replace(`/Encrypt ${E} 0 R`, v.entry.replaceAll("{N}", String(E)));
  out += `trailer\n${trailer}\nstartxref\n${xrefAt}\n%%EOF\n`;
  if (v.fakeTrailer) out += `trailer\n<< /Size ${size} /Root ${p.root} >>\nstartxref\n0\n%%EOF\n`;
  return textToBytes(out);
}

const PLAIN = "/Encrypt {N} 0 R";
const V3_ENTRY = "/Foo (a\n%) /Encrypt {N} 0 R";
const V3R_ENTRY = "/Foo (a\r%) /Encrypt {N} 0 R";
const V5_ENTRY = "/Foo (>> stream\n) /Encrypt {N} 0 R /Bar (endstream)";
const ESCAPED = "/Encr#79pt {N} 0 R";
const COMMENTED = "/Encrypt%c\n {N} 0 R";

export type AdversarialName =
  | "V0" | "V1" | "V2" | "V3" | "V3r" | "V5" | "V6" | "V7" | "V8" | "V9"
  | "W1" | "W2" | "W3" | "W4" | "W5" | "X0" | "X1";

const TABLE: Record<Exclude<AdversarialName, "X0" | "X1">, Variant & { open: boolean }> = {
  V0: { open: false, hide: false, entry: PLAIN, fakeTrailer: false },
  V1: { open: false, hide: true, entry: PLAIN, fakeTrailer: false },
  V2: { open: false, hide: true, entry: COMMENTED, fakeTrailer: false },
  V3: { open: false, hide: true, entry: V3_ENTRY, fakeTrailer: false },
  V3r: { open: false, hide: true, entry: V3R_ENTRY, fakeTrailer: false },
  V5: { open: false, hide: true, entry: V5_ENTRY, fakeTrailer: false },
  V6: { open: false, hide: false, entry: V3_ENTRY, fakeTrailer: false },
  V7: { open: false, hide: true, entry: ESCAPED, fakeTrailer: false },
  V8: { open: false, hide: false, entry: "/#45ncrypt {N} 0 R", fakeTrailer: false },
  V9: { open: false, hide: false, entry: PLAIN, fakeTrailer: true },
  W1: { open: true, hide: false, entry: PLAIN, fakeTrailer: true },
  W2: { open: true, hide: false, entry: V3_ENTRY, fakeTrailer: true },
  W3: { open: true, hide: false, entry: V5_ENTRY, fakeTrailer: true },
  W4: { open: true, hide: false, entry: ESCAPED, fakeTrailer: true },
  W5: { open: true, hide: false, entry: COMMENTED, fakeTrailer: true },
};

/** 꾸민 암호 문서의 바이트. 같은 실행 안에서는 기준 문서를 한 번만 만든다 */
export async function adversarialDoc(name: AdversarialName): Promise<Uint8Array> {
  if (name === "X0" || name === "X1") {
    const x0 = await encryptFixture("ko-nanumgothic.pdf", { userPassword: "", ownerPassword: "owner-5678" });
    if (name === "X0") return x0;
    // 교차 참조 스트림 객체 앞에 「%>>stream」 주석 줄을 넣고 startxref 를 그만큼 민다(앞 객체 위치는 그대로)
    const text = bytesToText(x0);
    const sx = text.lastIndexOf("startxref");
    const at = Number(/startxref\s+(\d+)/.exec(text.slice(sx))?.[1]);
    const insert = "%>>stream\n";
    const moved = `${text.slice(0, at)}${insert}${text.slice(at, sx)}startxref\n${at + insert.length}\n%%EOF\n`;
    return textToBytes(moved);
  }
  const v = TABLE[name];
  const base = v.open ? (cache.open ??= await encryptedTableDoc(OPEN_PASSWORD)) : (cache.owner ??= await encryptedTableDoc(""));
  return rebuild(parseTableDoc(base), v);
}

const cache: { open?: Uint8Array; owner?: Uint8Array } = {};

export const ADVERSARIAL_NAMES: readonly AdversarialName[] = [
  "V0", "V1", "V2", "V3", "V3r", "V5", "V6", "V7", "V8", "V9", "W1", "W2", "W3", "W4", "W5", "X0", "X1",
];
