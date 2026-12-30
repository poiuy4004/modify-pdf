// 예외를 로그에 남길 때 쓰는 요약. 메시지에는 파일 내용·암호가 섞일 수 있어 이름과 첫 스택 줄만 남긴다.
// V8 의 stack 은 "이름: 메시지" 머리 뒤에 "    at …" 줄이 온다. 메시지가 여러 줄이면 그 안에도 "at " 으로 시작하는 줄이
// 있을 수 있으므로(최종 검토 F4) 머리를 잘라 낸 뒤에서만 찾는다. 머리가 지금 이름·메시지와 맞지 않으면(만든 뒤 메시지를
// 바꿈 등) 어디까지가 메시지인지 알 수 없으므로 스택 줄을 고르지 않는다.
export function describeError(e: unknown): string {
  if (!(e instanceof Error)) return "비 Error 예외";
  const stack = e.stack ?? "";
  const head = e.message === "" ? e.name : `${e.name}: ${e.message}`;
  const rest = stack.startsWith(head) ? stack.slice(head.length) : "";
  const frame = rest.split("\n").find((line) => line.trimStart().startsWith("at "));
  return `${e.name} ${frame?.trim() ?? "(스택 없음)"}`;
}
