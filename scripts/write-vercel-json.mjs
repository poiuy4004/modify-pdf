// vercel.json 을 src/config/security-headers.ts 의 정의로 다시 만든다(손으로 고치지 않는다).
// npm test 의 security-headers.test.ts 가 두 내용이 어긋나면 실패한다. 배포는 하지 않는다.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { vercelConfig } from "../src/config/security-headers.ts";

const target = join(import.meta.dirname, "..", "vercel.json");
writeFileSync(target, `${JSON.stringify(vercelConfig(), null, 2)}\n`);
console.log("vercel.json 을 다시 만들었습니다");
