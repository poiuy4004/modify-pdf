// 워커 쪽 메시지 처리. Worker 전역을 직접 만지지 않고 주입받아 Node 에서 시험한다.
import type { EngineRequest, EngineResponse, WorkerMessage } from "./protocol.ts";
import type { Session } from "./session.ts";

/** 워커 전역에서 쓰는 부분만 */
export interface WorkerScopeLike {
  onmessage: ((event: { data: WorkerMessage }) => void) | null;
  onmessageerror: (() => void) | null;
  onunhandledrejection: ((event: { reason: unknown; preventDefault(): void }) => void) | null;
  postMessage(message: EngineResponse, transfer?: ArrayBuffer[]): void;
}

const FAILED_MESSAGE = "엔진 응답을 보내지 못했습니다";

const FATAL_MESSAGE = "엔진 워커에서 복구할 수 없는 오류가 발생했습니다";

/**
 * 처리되지 않은 예외를 만드는 fatal 을 만든다. 던지는 것은 고정 문구의 새 Error 이고 원문은 report 로만 보낸다
 * (콘솔·error 이벤트에 파일 내용·암호가 섞인 원문이 실리지 않게). schedule 은 setTimeout 처럼 다음 턴에 실행한다.
 */
export function createFatal(report: (e: unknown) => void, schedule: (fn: () => void) => void): (e: unknown) => void {
  return (e) => {
    report(e);
    schedule(() => {
      throw new Error(FATAL_MESSAGE);
    });
  };
}

/**
 * 요청을 세션에 넘기고 응답을 보낸다. 보내기가 던져도(구조화 복제 실패 등) 그 요청 id 로 internal 오류를 보내고,
 * 그것마저 못 보내면 fatal 로 올린다. self.close() 는 부모에 아무 이벤트도 없어(Chromium 에서 확인) 요청이 영원히 대기한다.
 * fatal: 처리 밖에서 생긴 오류(역직렬화 실패·처리되지 않은 거절)를 워커의 처리되지 않은 예외로 올린다.
 *   브라우저는 처리되지 않은 예외를 Worker 의 error 이벤트로 화면에 알린다. unhandledrejection 은 그렇게 알려지지 않는다.
 */
export function attachWorker(scope: WorkerScopeLike, session: Session, fatal: (e: unknown) => void): void {
  async function respond(req: EngineRequest): Promise<void> {
    try {
      const { response, transfer } = await session.handle(req);
      scope.postMessage(response, transfer);
    } catch (e) {
      try {
        scope.postMessage({ id: req.id, ok: false, error: { code: "internal", message: FAILED_MESSAGE } });
      } catch {
        fatal(e);
      }
    }
  }
  scope.onmessage = (event) => {
    const data = event.data;
    // 그만두기 알림은 차례에 서지 않는다(차례를 기다리는 요청·돌고 있는 요청에 바로 표시 — 답 없음)
    if (typeof data === "object" && data !== null && data.type === "cancel") return session.cancel(data.target);
    void respond(data);
  };
  scope.onmessageerror = () => fatal(new Error("엔진 워커가 받은 메시지를 읽지 못했습니다"));
  scope.onunhandledrejection = (event) => {
    event.preventDefault();
    fatal(event.reason);
  };
}
