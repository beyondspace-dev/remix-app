# 프로젝트 lifecycle

remixApp project lifecycle은 package 설치, Host load, project `mount`, Android Activity pause/resume, reset 또는 교체에 따른 `unmount`로 구성됩니다. 각 mount는 전용 iframe 문서에서 실행되고 stop할 때 문서 전체가 폐기되므로, 이전 회차의 listener나 timer가 다음 회차에 남지 않습니다.

## lifecycle 개요

```text
.remixprj install
      │
      ▼
active project 선택
      │
      ▼
manifest 검증 → policy 적용 → style/module load
      │
      ▼
mount(container, context)
      │
      ├── Activity paused / resumed
      │
      ├── context.project.reset()
      │          │
      │          └── stop → 같은 package start
      │
      └── project 교체 / Host 종료
                 │
                 ▼
destroyed event → project cleanup → context/Host cleanup
```

## 설치와 active project

Android Host의 package import는 다음 filesystem slot을 사용합니다.

```text
files/remix/projects/
├─ staging/
├─ active/
└─ previous/
```

새 package를 staging에 unpack한 뒤 기존 active를 previous로 옮기고 staging을 active로 바꿉니다. 이전 정상 프로젝트는 previous에 보존합니다. 새 프로젝트 실행을 확인하고, 실행에 실패하면 이전 슬롯과 기기 설정을 복원합니다. 필수 설정 입력 대기는 실패에서 제외합니다.

이 단계는 project JavaScript가 실행되기 전입니다. package 교체 성공이 `mount()` 성공까지 의미하지는 않습니다.

## Host start 순서

Android Host의 project runtime은 다음 순서로 시작합니다.

1. 기존 project가 있으면 먼저 stop합니다.
2. base URL을 정규화합니다.
3. `project.json`을 fetch합니다.
4. manifest shape와 compatibility version을 검증합니다.
5. project별 subscription scope와 event bus를 만듭니다.
6. native status, lifecycle, MQTT와 action bridge를 연결합니다.
7. manifest의 project policy를 적용합니다.
8. project 전용 iframe 문서를 새로 만들고 `@remixapp/sdk/context`가 읽을 context를 연결합니다.
9. iframe의 `<head>`에 `src/style.css`를 load합니다.
10. cache-buster가 붙은 `src/index.js`를 iframe 안에서 dynamic import합니다.
11. `mount(container, context)`를 await합니다.
12. 반환값이 함수면 cleanup으로 보관합니다.
13. native runtime에 mounted 상태를 알리고 `project:lifecycle: mounted`를 emit합니다.

## project 문서

`container`는 iframe `<body>` 안의 `<div data-remix-project-mount>`입니다. 이 iframe 문서 전체를 project가 소유합니다.

- `document`, `window`, `document.body`에 자유롭게 접근하고 listener를 등록할 수 있습니다.
- CSS의 `:root`, `html`, `body`, `@font-face`, `100vh`는 project 문서를 기준으로 적용됩니다. 기본으로 `body`의 margin은 `0`이고 `container`는 화면 높이를 채웁니다.
- `document.body`에 modal이나 portal을 추가해도 stop할 때 함께 제거됩니다.
- `window.parent`와 `window.top`은 Host 문서입니다. 접근하거나 값을 저장하지 마세요. Host에 남긴 참조는 이전 회차의 메모리를 붙잡습니다.
- `location.reload()`나 다른 주소로 이동하면 Host가 감지하여 project를 reset합니다. 다시 시작할 때는 `context.project.reset()`을 사용합니다.

context가 돌려주는 값과 오류는 Host 문서에서 만들어집니다. `error instanceof Error`나 `payload instanceof Uint8Array`는 `false`가 될 수 있으므로 `error.name`, `ArrayBuffer.isView(payload)`로 구분합니다.

## mount 계약

```ts
export type RemixAppMount = (
  container: HTMLElement,
  context: RemixAppContext,
) =>
  | void
  | Promise<void>
  | RemixAppUnmount
  | Promise<RemixAppUnmount>;
```

동기 예:

```ts
export const mount: RemixAppMount = (container) => {
  const root = document.createElement("main");
  container.append(root);
};
```

비동기 초기화와 cleanup:

```ts
export const mount: RemixAppMount = async (container) => {
  const controller = new AbortController();
  const response = await fetch("https://example.com/state", {
    signal: controller.signal,
  });
  const root = document.createElement("main");
  root.textContent = await response.text();
  container.append(root);

  return () => {
    controller.abort();
  };
};
```

`mount`가 reject하거나 throw하면 project start가 실패하고 Host는 생성된 iframe, context subscription과 policy를 정리한 뒤 오류를 표시합니다.

## Android Activity lifecycle

project가 mounted된 동안 Activity 상태는 `context.events`로 전달됩니다.

```ts
context.events.on("project:lifecycle", ({ state }) => {
  if (state === "paused") pauseVisualEffects();
  if (state === "resumed") resumeVisualEffects();
});
```

| 상태 | 원천 |
| --- | --- |
| `mounted` | project `mount()` 성공 후 Host runtime |
| `paused` | Android plugin `handleOnPause()` |
| `resumed` | Android plugin `handleOnResume()` |
| `destroyed` | project runtime stop 시작 |

Activity pause는 project unmount가 아닙니다. project DOM과 JavaScript context는 유지됩니다. native foreground service와 MQTT connection도 별도 lifecycle로 계속 동작할 수 있습니다.

Activity 상태와 관계없이 native runtime에서 선언적으로 실행할 제한된 action은 [nativeEvents](../reference/native-events.md)를 사용합니다. rule의 `activityState`를 `inactive`, `resumed`, `always`로 설정할 수 있습니다.

## stop과 unmount 순서

project reset, 교체 또는 Host exit 시 다음 순서로 stop합니다.

1. runtime이 current project 참조를 비웁니다.
2. native runtime mounted state를 `false`로 바꿉니다.
3. `project:lifecycle`의 `destroyed`를 emit합니다.
4. `context.lifecycle`을 취소합니다.
5. project `mount`가 반환한 cleanup을 최대 3초 동안 await합니다. 이때까지는 context를 사용할 수 있습니다.
6. context를 차단하고 iframe을 제거합니다.
7. context subscription scope를 일괄 정리합니다.
8. kiosk, input, orientation, keyboard, timeout, system UI와 screen policy를 해제합니다.
9. project가 만든 Host panel 내용을 지웁니다.

cleanup이 throw하거나 3초 안에 끝나지 않아도 Host는 오류를 기록하고 나머지 단계를 계속 실행합니다.

### 종료된 회차의 호출

6단계 이후 이전 회차의 `context`를 호출하면 기기나 새 회차에 영향을 주지 않습니다.

- `device`, `mqtt`, `project.reset()`의 Promise는 `AbortError`로 reject됩니다. 처리하지 않아도 unhandled rejection은 발생하지 않습니다.
- `host.panel`과 `events.on()`은 아무 일도 하지 않습니다.
- 차단된 호출은 회차마다 API별로 한 번 console에 경고로 남습니다. Android Host에서는 관리 로그에도 `Blocked late project call: <API>`로 기록됩니다.

## 자동 정리되는 것

Host project scope가 소유하므로 unmount 시 자동으로 정리됩니다.

- `context.events.on()` 구독
- `context.lifecycle.setTimeout()`과 `setInterval()` timer
- `context.lifecycle.signal`을 사용하는 취소 가능 작업
- `context.flow()`로 만든 flow와 현재 상태가 시작한 작업
- `componentScope()`로 만든 scope와 그 scope로 시작한 작업
- 해당 event source가 연 status listener와 native plugin listener
- project-owned Host panel 내용
- `context.audio`로 재생한 소리, `screen.keepAwake()` 요청, `device.camera.attach()`로 연 카메라
- manifest 및 runtime 호출로 적용된 project policy
- iframe 문서와 그 안의 DOM, style, module 변수
- `window`/`document` listener, `setTimeout()`, `setInterval()`, `requestAnimationFrame` loop
- observer, WebSocket, EventSource, AudioContext와 iframe 안에서 재생한 media

프로젝트가 실행되는 동안 계속 필요한 자원을 해제하려고 cleanup에 따로 모을 필요는 없습니다.

## 프로젝트가 직접 정리할 것

iframe을 제거해도 자동으로 끝나지 않거나 종료 전에 할 일이 있을 때만 cleanup을 반환합니다.

- 종료 시 저장하거나 외부로 보내야 하는 마지막 상태
- 정상 종료 메시지가 필요한 외부 연결
- `getUserMedia()`로 직접 연 microphone처럼 즉시 놓아야 하는 하드웨어
- Worker, BroadcastChannel처럼 iframe 밖과 연결된 자원

```ts
export const mount: RemixAppMount = (container, context) => {
  context.events.on("device:key", handleDeviceKey); // 자동 정리
  document.addEventListener("pointerdown", handlePointer); // 자동 정리
  setInterval(updateClock, 1000); // 자동 정리

  void context.device.camera.attach(video); // 자동 정리

  const microphone = navigator.mediaDevices.getUserMedia({ audio: true });

  return async () => {
    (await microphone).getTracks().forEach((track) => track.stop());
  };
};
```

## reset

```ts
await context.project.reset();
```

reset은 현재 base URL을 보관한 뒤 완전한 `stop()`과 `start()`를 실행합니다. 다음 값은 새로 만들어집니다.

- iframe 문서와 `window`
- project module과 module-level state
- `RemixAppContext`
- event bus와 subscription scope
- runtime status bridge

따라서 module 변수나 `window`에 저장한 값은 reset 때마다 초기 상태로 돌아갑니다. `localStorage`, IndexedDB, `context.storage`처럼 저장소에 쓴 값은 유지됩니다.

## browser dev와 HMR

`remix-cli dev`에서 entry module이 HMR로 갱신되면 browser 개발 Host도 기존 project를 stop하고 새 iframe에서 mount합니다. iframe 격리, context 차단과 자동 정리는 Android runtime과 같은 코드와 순서를 사용합니다. CSS만 바뀌면 reset 없이 적용됩니다.

browser dev의 [화면 끄고 켜기](../reference/cli.md#화면-끄고-켜기), native policy와 MQTT는 simulation 또는 unsupported 동작이므로 Android lifecycle 최종 검증을 대체하지 않습니다.

## 관련 문서

- [아키텍처](architecture.md)
- [project package](project-package.md)
- [이벤트와 상태](../reference/events.md)
- [nativeEvents](../reference/native-events.md)
- [문제 해결](../guides/troubleshooting.md)
