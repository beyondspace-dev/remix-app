# RemixAppContext

`RemixAppContext`는 프로젝트가 Host와 Android 기기 기능을 사용하는 공개 진입점입니다. 필요한 파일에서 바로 import합니다.

```ts
import { context } from "@remixapp/sdk/context";

export async function wakeUp() {
  await context.device.screen.wake();
}
```

module 최상위에서도 쓸 수 있습니다. 회차마다 새 iframe에서 module을 다시 불러오므로 reset 뒤에는 새 context를 받고, 이전 회차의 context가 남지 않습니다.

Host는 같은 객체를 `mount(container, context)`의 두 번째 인자로도 전달합니다. 둘 중 편한 쪽을 사용하세요.

`@remixapp/sdk/context`는 Host가 실행한 프로젝트 안에서만 동작합니다. `remix.config.ts`, Worker, Node.js 테스트에서 import하면 오류가 발생합니다. 이런 곳과 함께 쓰는 코드는 context를 인자로 받으세요.

프로젝트에서는 Capacitor plugin이나 `@remixapp/core`를 직접 사용하지 않고 이 context만 사용합니다.

## API 영역

| 영역 | 용도 |
| --- | --- |
| `context.lifecycle` | 현재 mount에 속한 timer와 비동기 작업 취소 signal |
| `context.project` | 현재 프로젝트 metadata, manifest, reset |
| `context.constants` | Host가 결정한 현재 기기의 Constant 값 |
| `context.resources` | `.remixprj`의 `resources/` URL 생성 |
| `context.audio` | 음원 재생 |
| `context.images` | 이미지 미리 불러오기 |
| `context.device` | 화면, 상태, 입력, 미디어 볼륨, 진동, 카메라 |
| `context.events` | 기기 상태, key, lifecycle, MQTT event 구독 |
| `context.mqtt` | manifest에 선언된 MQTT 상태 확인과 publish |
| `context.host` | Host admin panel에 프로젝트별 control 표시 |
| `context.flow` | 진행 단계 정의와 단계별 자동 정리 (선택) |

## lifecycle

`context.lifecycle`로 만든 timer는 현재 project가 unmount, reset, 교체되거나 mount에 실패하면 자동으로 취소됩니다. 반환된 함수로 실행 중에 먼저 취소할 수도 있습니다.

```ts
const stopClock = context.lifecycle.setInterval(updateClock, 1000);
const cancelIntro = context.lifecycle.setTimeout(showIntro, 5000);

stopClock();
cancelIntro();
```

취소를 지원하는 비동기 API에는 현재 mount의 `AbortSignal`을 전달합니다.

```ts
const response = await fetch(context.resources.url("data/scenes.json"), {
  signal: context.lifecycle.signal,
});
```

이 lifecycle은 한 번의 project mount 범위입니다. Activity의 `paused`/`resumed` 상태에서는 유지되고 `destroyed` 뒤에는 취소됩니다. 일반 `Promise` 자체는 취소할 수 없으므로 별도의 `safePromise` API는 제공하지 않습니다.

## project

```ts
console.log(context.project.name);
console.log(context.project.version);
console.log(context.project.manifest.runtimeApiVersion);

await context.project.reset();
```

`reset()`은 Host APK를 종료하지 않고 현재 프로젝트만 정리한 뒤 다시 mount합니다. reset 호출 뒤에는 기존 DOM이나 비동기 작업이 계속 유효하다고 가정하지 마세요.

## constants

`context.constants`는 Host가 기기 override와 프로젝트 default를 합쳐 결정한 읽기 전용 문자열 객체입니다.

```ts
console.log(context.constants.deviceId);
console.log(context.constants.brokerHost);
```

기기 override가 default보다 우선합니다. 둘 다 없는 optional Constant는 객체에 포함되지 않습니다. 프로젝트 코드는 이 객체를 변경하거나 저장할 수 없으며 값 변경은 Host admin UI에서 수행합니다.

선언, required 시작 조건, `{{Constants.id}}` 치환과 dev 환경 제한은 [Constants 레퍼런스](constants.md)를 참고하세요.

## resources

`resources/`를 기준으로 한 path를 WebView에서 사용할 수 있는 URL로 변환합니다.

```ts
const video = document.createElement("video");
video.src = context.resources.url("video/intro.mp4");
```

인자는 프로젝트 package의 `resources/` 아래 상대 경로입니다. source에서 import하여 Vite가 번들링한 asset에는 이 API를 사용하지 않습니다.

## audio

음원을 재생합니다. `resources/` 아래의 파일은 상대 경로로, import한 파일은 URL 그대로 전달합니다.

```ts
await context.audio.preload(["audio/voice.wav", "audio/ring.mp3"]);

const voice = await context.audio.play("audio/voice.wav", { volume: 1.4 });
if ((await voice.ended) === "finished") showNextScene();
```

| 메서드 | 설명 |
| --- | --- |
| `preload(sources, options?)` | 음원을 디코딩해 메모리에 보관합니다. 모두 준비되면 resolve되고, 하나라도 읽지 못하면 reject됩니다. |
| `unload(sources?)` | 보관한 음원을 해제합니다. 인자를 생략하면 전부 해제합니다. 재생 중인 소리는 끝까지 나옵니다. |
| `play(source, options?)` | 재생을 시작하면 `RemixSound`로 resolve됩니다. 파일이 없거나 재생할 수 없으면 reject됩니다. |
| `stop(source, fadeOut?)` | 해당 파일의 소리를 모두 멈춥니다. |
| `stopAll(fadeOut?)` | project가 재생한 소리를 모두 멈춥니다. |

`play()` 옵션은 다음과 같습니다.

| 옵션 | 기본값 | 설명 |
| --- | --- | --- |
| `loop` | `false` | 멈출 때까지 반복합니다. |
| `volume` | `1` | `0`부터 `4`까지의 배율입니다. `1`보다 크면 원본보다 크게 증폭하며 소리가 찌그러질 수 있습니다. |
| `fadeIn` | `0` | 서서히 커지는 시간(ms)입니다. |
| `overlap` | `false` | `true`이면 같은 경로의 소리를 멈추지 않고 겹쳐 재생합니다. |

반환된 `RemixSound`로 재생 하나를 제어합니다.

| 멤버 | 설명 |
| --- | --- |
| `ended` | 끝까지 재생하면 `"finished"`, `stop()`이나 같은 경로의 재시작으로 멈추면 `"stopped"`로 resolve됩니다. |
| `pause()`, `resume()` | 멈춘 위치에서 이어서 재생합니다. |
| `setVolume(volume, fade?)` | 재생 중 배율을 바꿉니다. `fade`는 변화 시간(ms)입니다. |
| `stop(fadeOut?)` | 재생을 끝냅니다. |

`src/`의 음원은 `?no-inline`을 붙여 import합니다. 붙이지 않으면 음원이 base64로 JavaScript에 들어갑니다.

```ts
import RING from "./assets/ring.mp3?no-inline";

await context.audio.play(RING);
```

project가 종료되면 모든 소리가 자동으로 멈춥니다. 이때 `ended`는 resolve되지 않으므로 `await voice.ended` 다음 단계가 실행되지 않습니다.

### 미리 불러오기

`preload()`한 음원만 메모리에 보관합니다. 나머지는 재생할 때마다 파일에서 읽으므로 시작이 조금 늦을 수 있습니다. 효과음처럼 바로 나와야 하는 소리는 `mount`에서 미리 불러옵니다.

```ts
await context.audio.preload("audio/intro.wav");
await context.audio.preload("audio/ring.mp3", { unload: "onReset" });
await context.audio.preload("audio/button.wav", { unload: "never" });
```

`unload` 옵션으로 메모리에서 해제할 시점을 고릅니다.

| 값 | 해제 시점 | 알맞은 음원 |
| --- | --- | --- |
| `"afterPlay"`(기본값) | 재생이 끝나거나 멈춘 뒤 | 한 회차에 한 번 나오는 음성 |
| `"onReset"` | project를 초기화할 때 | 한 회차에 여러 번 나오는 벨소리 |
| `"never"` | 해제하지 않음 | 매 회차 반복하는 버튼 효과음 |

- `"afterPlay"`는 같은 음원이 겹쳐 재생 중이면 마지막 소리가 끝난 뒤 해제합니다. 재생하지 않은 음원은 초기화할 때 해제합니다.

- 이미 보관한 음원은 다시 디코딩하지 않으므로 `mount`마다 같은 코드를 호출해도 됩니다. 옵션은 마지막 호출을 따릅니다.
- 앱을 다시 시작하거나 project를 새로 배포하면 `unload` 값과 관계없이 모두 해제합니다.
- 불러오는 중에 `play()`를 호출하면 기다리지 않고 파일에서 읽으며 재생합니다.
- 디코딩한 음원은 스테레오 1초에 약 0.4MB를 차지합니다. 합계가 96MB를 넘으면 콘솔에 경고합니다. 긴 배경음은 미리 불러오지 않는 편이 좋습니다.

기기 전체의 미디어 볼륨은 `context.device.audio`로 조절합니다.

## images

이미지를 화면에 처음 넣을 때 한두 프레임 비어 보이지 않도록 미리 불러옵니다.

```ts
import BG from "./assets/bg.png?no-inline";

await context.images.preload(["images/ending.png", BG]);
```

| 메서드 | 설명 |
| --- | --- |
| `preload(sources)` | 이미지를 불러오고 디코딩합니다. 모두 준비되면 resolve되고, 하나라도 읽지 못하면 reject됩니다. |
| `unload(sources?)` | 보관한 이미지를 해제합니다. 인자를 생략하면 전부 해제합니다. |

`preload()`한 뒤에는 `<img>`나 CSS `background`에서 같은 파일을 평소처럼 사용합니다. 요소를 미리 만들어 둘 필요는 없습니다.

```svelte
<img src={BG} alt="" />
<div style={`background-image: url("${BG}")`}></div>
```

- `context.audio`처럼 `resources/` 아래의 상대 경로나 import한 URL을 받습니다.
- `resources/`의 파일은 `context.resources.url("images/ending.png")`와 CSS의 `url("$resources/images/ending.png")`에 모두 적용됩니다.
- `src/`의 이미지는 `?no-inline`을 붙여 import합니다. CSS에 직접 적은 `url("./assets/bg.png")`는 빌드할 때 base64로 들어가므로 적용되지 않습니다.
- 이미 보관한 이미지는 다시 불러오지 않습니다. project가 종료되면 모두 해제하므로 `mount`마다 호출합니다.
- 빈 프레임은 생기지 않지만, 큰 이미지는 화면에 나오기까지 조금 걸릴 수 있습니다. 이미지를 표시할 크기에 맞게 줄이는 편이 좋습니다.

## device.screen

| 메서드 | 설명 |
| --- | --- |
| `wake()` | 화면을 깨우거나 interactive 상태로 전환하도록 요청합니다. |
| `keepAwake()` | 반환된 함수를 호출할 때까지 화면을 켜 둡니다. 전원 버튼으로 꺼도 다시 켭니다. |
| `getPixelRatio()` | 프로젝트의 CSS 1px이 차지하는 실제 픽셀 수를 반환합니다. |
| `setKeepOn(enabled)` | runtime의 화면 켜짐 유지 상태를 바꿉니다. |
| `setAutoBrightness(enabled)` | Android 자동 밝기를 켜거나 끕니다. |
| `setBrightness(value)` | 앱 화면 밝기를 `0`부터 `1` 사이 값으로 설정합니다. |
| `setOrientation(orientation)` | 실행 중 화면 방향 정책을 바꿉니다. |
| `setTimeout(ms | undefined)` | 화면 꺼짐 시간을 설정하거나 가능한 경우 이전 값 복원을 요청합니다. |

Host와 기기 정책은 입력값을 보정하거나 지원하지 않는 요청을 무시할 수 있습니다.

```ts
await context.device.screen.setAutoBrightness(false);
await context.device.screen.setBrightness(0.35);
await context.device.screen.setOrientation("landscape");
```

canvas를 선명하게 그리려면 `devicePixelRatio` 대신 `getPixelRatio()`를 사용하세요. [`screen.designWidth`](configuration.md#screendesignwidth)로 확대한 배율까지 들어 있습니다.

```ts
const ratio = context.device.screen.getPixelRatio();
canvas.width = Math.round(canvas.clientWidth * ratio);
canvas.height = Math.round(canvas.clientHeight * ratio);
canvas.getContext("2d")?.scale(ratio, ratio);
```

## 기기 상태

현재 상태는 `get()`으로 읽습니다.

```ts
const [battery, network, screen, keyboard] = await Promise.all([
  context.device.status.battery.get(),
  context.device.status.network.get(),
  context.device.status.screen.get(),
  context.device.keyboard.get(),
]);
```

상태 변화는 `context.events`에서 구독합니다.

```ts
context.events.on("device:status:network", (network) => {
  console.log(network.connected, network.type);
});
```

상태 payload는 다음 정보를 제공합니다.

| 상태 | 주요 필드 |
| --- | --- |
| battery | `level`, `charging` |
| network | `connected`, `type` |
| screen | `interactive`, `keepOn`, `autoBrightness`, `brightness`, `timeout`, `orientation` |
| keyboard | `visible`, `height` |

## device.input

```ts
await context.device.input.captureBack(true);
await context.device.input.captureKeys(["VOLUME_UP", "VOLUME_DOWN"]);
```

실행 중 captured key 목록을 교체합니다. 전달된 key event는 `context.events.on("device:key", ...)`으로 받습니다.

## device.audio와 device.vibration

```ts
const volume = await context.device.audio.getVolume();
await context.device.audio.setVolume(Math.min(1, volume + 0.1));

await context.device.vibration.trigger(180);
await context.device.vibration.trigger(180, 0.5);

await context.device.vibration.play({
  kind: "pattern",
  segments: [
    { duration: 100, intensity: 1 },
    { duration: 50, intensity: 0 },
    { duration: 100, intensity: 0.5 },
  ],
  repeat: true,
});

await context.device.vibration.stop();
```

미디어 볼륨과 진동 intensity는 `0`부터 `1` 사이입니다. `oneShot` intensity는 0보다 커야 하며 pattern에서는 `0`이 정지 구간입니다. intensity는 생략하면 `1`입니다. 진동 duration의 단위는 ms이며 1 이상의 정수여야 합니다.

`trigger(duration, intensity?)`는 단발 진동을 재생합니다. `play()`는 `oneShot`, `pattern`, `preset` 효과를 재생하며 `stop()`은 현재 진동을 중단합니다. pattern은 `vibrationPattern("fff_ 999")`처럼 문자열로도 만들 수 있습니다. 자세한 사용법은 [기기 제어](../guides/device-control.md)를 참고하세요.

## device.camera

```ts
const camera = await context.device.camera.attach(video, { facing: "back" });

camera.stop();
```

`attach(video, options?)`는 카메라 화면을 `<video>`에 연결하고 재생을 시작하면 resolve됩니다. 카메라를 열 수 없으면 reject됩니다. `width`와 `height`로 원하는 해상도를 요청합니다.

`facing`은 `"back"`(기본값) 또는 `"front"`입니다. 같은 방향에 렌즈가 여러 개면 Host가 자동 초점이 되는 주 카메라를 고릅니다.

특정 렌즈가 필요하면 `list()`로 확인한 번호를 `id`로 지정합니다.

```ts
const cameras = await context.device.camera.list();
// [{ id: "0", facing: "back", autoFocus: true, label: "Camera 0 (back)" }, ...]

await context.device.camera.attach(video, { id: "2" });
```

번호는 기종마다 다릅니다. 여러 기종에서 쓴다면 번호를 [Constants](constants.md)에 두고 기기별로 설정하세요. 개발 서버의 브라우저는 렌즈 정보를 알 수 없어 `facing`과 `autoFocus`를 생략하고, `id`도 기기와 다른 값을 반환합니다.

## events

지원하는 event는 다음과 같습니다.

| event | payload |
| --- | --- |
| `device:key` | captured key와 `down`/`up` action |
| `device:screen:on`, `device:screen:off` | 화면이 켜지거나 꺼진 순간 |
| `device:status:battery` | 배터리 잔량과 충전 상태 |
| `device:status:network` | 연결 여부와 network type |
| `device:status:screen` | 화면과 밝기 설정 및 상태 |
| `device:status:keyboard` | soft keyboard 표시 여부와 높이 |
| `project:lifecycle` | `mounted`, `paused`, `resumed`, `destroyed` |
| `mqtt:status` | MQTT 연결 상태 변화 |
| `mqtt:message` | 고정 subscription에서 수신한 메시지 |

```ts
context.events.on("device:key", ({ key, action }) => {
  if (key === "VOLUME_UP" && action === "down") {
    console.log("next scene");
  }
});
```

### 구독 수명

`context.events.on()`으로 만든 구독은 프로젝트 runtime의 subscription scope에 등록됩니다. Host는 프로젝트 unmount 시 이 scope를 자동으로 정리합니다. 프로젝트가 실행되는 동안 계속 필요한 이벤트 및 상태 변화 구독은 명시적으로 unsubscribe할 필요가 없습니다.

실행 중 특정 화면이나 단계가 끝났을 때 구독을 먼저 중단하려면 반환 함수를 사용합니다.

```ts
const stopWaiting = context.events.on("device:key", handleAnswerKey);

function closeAnswerStep() {
  stopWaiting();
}
```

project가 직접 등록한 DOM listener와 timer는 project 문서와 함께 폐기됩니다. 직접 정리해야 하는 예외는 [project lifecycle](../concepts/lifecycle.md)을 참고하세요.

## mqtt

연결은 `remix.config.ts`에서 미리 선언합니다. runtime에서는 상태를 읽고 publish할 수 있지만 연결 설정이나 topic subscription을 바꿀 수 없습니다.

```ts
const status = await context.mqtt.getStatus("primary");

await context.mqtt.publish("primary", "room/state", "ready", {
  qos: 1,
  retain: true,
});

context.events.on("mqtt:message", (message) => {
  console.log(message.connection, message.topic, message.payload);
});
```

`payload`는 publish할 때 `string | Uint8Array`, 수신 event에서는 `Uint8Array`입니다.

## host.panel

Host admin panel에 프로젝트 전용 버튼과 상태 row를 표시합니다.

```ts
context.host.panel.status.set([
  { id: "scene", label: "Scene", text: "Lobby" },
]);

context.host.panel.buttons.set([
  {
    label: "Reset project",
    action: () => context.project.reset(),
  },
]);

context.host.panel.status.setText("scene", "Airport");
```

`set()`은 기존 프로젝트 소유 목록을 교체합니다. `remove(id)`와 `clear()`로 상태 row를 지울 수 있고, button group은 `clear()`로 지웁니다. Host는 프로젝트 종료 시 프로젝트 소유 panel 내용을 정리합니다.

## flow

진행 단계를 상태로 정의하고, 상태를 벗어날 때 그 상태가 시작한 작업을 자동으로 정리합니다. 사용하지 않아도 됩니다.

```ts
const story = context.flow("story", {
  standby: {},
  ranOut: {
    label: "배터리 부족",
    enter(scope) {
      scope.audio.play("audio/low-battery.wav", { loop: true });
    },
  },
});

story.go("ranOut");
```

| 옵션 | 기본값 | 설명 |
| --- | --- | --- |
| `initial` | 첫 번째 상태 | 시작할 상태입니다. |
| `label` | flow 이름 | 운영자 화면에 보일 이름입니다. |
| `operator` | `true` | `false`이면 Host panel과 Desktop Manager에 나타나지 않습니다. |

상태에 값을 넘기려면 `enter`의 두 번째 인자에 타입을 적고 `go(state, { args })`로 이동합니다. 현재 인자와 scope는 `entry`나 `expect(state)`로 읽습니다. 현재 상태의 순서는 `story.is(">=", "ranOut")`처럼 비교합니다.

이동 방법, 인자, `scope`가 정리하는 범위, 여러 flow와 Svelte 5 연결은 [flow로 단계 관리](../guides/flow.md)를 참고하세요.

Svelte 5에서는 `@remixapp/sdk/svelte`의 `componentScope()`로 component가 사라질 때 정리되는 context를 만들 수 있습니다. 자세한 내용은 [Svelte component의 scope](../guides/svelte-scope.md)를 참고하세요.

## 관련 문서

- [아키텍처](../concepts/architecture.md)
- [프로젝트 설정](configuration.md)
- [Constants](constants.md)
- [이벤트와 상태](events.md)
- [MQTT](mqtt.md)
- [기기 제어](../guides/device-control.md)
- [flow로 단계 관리](../guides/flow.md)
- [Svelte component의 scope](../guides/svelte-scope.md)
- [Host panel](../guides/host-panel.md)
- [CLI](cli.md)
