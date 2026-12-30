// (Task 8 수정 1차) 브라우저에서 편집 모듈을 불러 보는 시도용 얇은 어댑터. import map 이 node:* 를 이 파일로 잇는다.
// 이름만 내주고, 부르면 던진다 — 파일 읽기·경로·자식 프로세스를 브라우저에서 흉내 내지 않는다(동작을 바꾸지 않으려고).
const no = (name) => () => { throw new Error(`브라우저에 없음: ${name}(어댑터는 이름만 내줌)`); };
export const readFileSync = no('node:fs readFileSync');
export const existsSync = no('node:fs existsSync');
export const readFile = no('node:fs/promises readFile');
export const writeFile = no('node:fs/promises writeFile');
export const mkdir = no('node:fs/promises mkdir');
export const dirname = no('node:path dirname');
export const join = no('node:path join');
export const resolve = no('node:path resolve');
export const execFile = no('node:child_process execFile');
export const fileURLToPath = no('node:url fileURLToPath');
export const promisify = no('node:util promisify');
