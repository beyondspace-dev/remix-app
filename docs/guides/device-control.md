# 기기 제어

프로젝트는 `context.device`로 화면, hardware input, media volume, 진동과 현재 기기 상태를 사용합니다. config의 고정 startup policy와 실행 중 context 호출을 구분하세요.

## startup policy와 runtime 제어

`remix.config.ts`는 project mount 전에 Host가 적용할 초기 정책입니다.

```ts
export default defineConfig({
  // ...
  kiosk: true,
  screen: {
    keepOn: true,
    autoBrightness: false,
    orientation: "portrait",
    timeout: 30000,
  },
  input: {
    capturedKeys: ["VOLUME_UP", "VOLUME_DOWN"],
    captureBack: true,
  },
});
```

`context.device`는 실행 중 scene이나 operator action에 따라 값을 바꿉니다.

```ts
await context.device.screen.setBrightness(0.35);
```

project 종료 시 Host는 project policy를 해제합니다. runtime 변경을 다음 project에 전달되는 global 상태로 사용하지 마세요.

## 화면 깨우기

```ts
await context.device.screen.wake();
```

Android Host는 Activity window flag와 짧은 wake lock으로 화면을 깨우도록 요청합니다. 기기 lock state, OS version과 device policy에 따라 최종 표시 동작이 다를 수 있습니다.

background event에서 즉시 화면을 깨워야 하면 JavaScript event handler가 아니라 `nativeEvents`의 첫 action으로 `device.screen.wake`를 사용합니다.

## 화면 켜짐 유지

```ts
await context.device.screen.setKeepOn(true);
```

Activity window의 keep-screen-on 상태를 바꿉니다. 시간이 지나도 꺼지지 않지만 전원 버튼을 누르면 꺼집니다. Host의 foreground service와 CPU wake lock은 별도 invariant이며 이 값으로 끄거나 켜지 않습니다.

### 전원 버튼으로 꺼도 다시 켜기

전화나 영상처럼 화면이 꺼지면 안 되는 구간에서는 `keepAwake()`를 사용합니다.

```ts
const release = context.device.screen.keepAwake();
const call = await context.audio.play("audio/call.wav");
await call.ended;
release();
```

- 화면이 꺼져 있으면 켜고, 유지하는 동안 전원 버튼으로 꺼도 Host가 바로 다시 켭니다.
- 여러 곳에서 요청하면 모두 해제한 뒤에만 화면이 꺼질 수 있습니다. 한 화면이 해제해도 다른 요청에는 영향을 주지 않습니다.
- project가 종료되면 모든 요청이 자동으로 해제됩니다.
- 운영자가 Desktop Manager에서 **화면 끄기**를 보내면 꺼진 상태를 유지합니다. 화면을 다시 켠 뒤부터 유지가 이어집니다.

## 밝기

```ts
await context.device.screen.setAutoBrightness(false);
await context.device.screen.setBrightness(0.7);
```

brightness는 `0`부터 `1`입니다. SDK action validation은 범위를 벗어나거나 유한하지 않은 값을 거부합니다.

Android Host는 app window brightness를 적용하고 가능한 경우 system brightness setting도 갱신합니다. system setting 권한 또는 device policy 제약에 따라 일부 동작이 실패하거나 제한될 수 있으므로 Promise 오류와 새 screen status를 확인합니다.

```ts
const status = await context.device.status.screen.get();
console.log(status.brightness, status.autoBrightness);
```

## 화면 방향

```ts
await context.device.screen.setOrientation("landscape");
```

지원 값:

```text
portrait | landscape | reversePortrait | reverseLandscape
sensor | fullSensor | locked | unspecified
```

`unspecified`는 Android가 기본 방향 결정을 다시 하도록 요청합니다. `locked`는 호출 시점 방향에 고정될 수 있습니다. 실제 device rotation과 Activity 재구성은 기기에서 확인합니다.

## 화면 timeout

```ts
await context.device.screen.setTimeout(30000);
```

단위는 ms이며 0 이상의 정수입니다. Host는 처음 timeout을 변경할 때 이전 system 값을 보관하고 다음 호출로 복원을 요청할 수 있습니다.

```ts
await context.device.screen.setTimeout(undefined);
```

system setting 변경 권한과 device policy에 따라 적용 또는 복원이 제한될 수 있습니다.

개발 서버에서는 [**자동 화면 꺼짐**](../reference/cli.md#화면-끄고-켜기)을 켜면 이 시간 뒤에 화면이 꺼집니다.

## 화면이 켜지고 꺼질 때

```ts
context.events.on("device:screen:off", ({ held }) => {
  if (!held) lock();
});
context.events.on("device:screen:on", () => updateClock());
```

`held`는 `keepAwake()` 때문에 곧 다시 켜지는 꺼짐이면 `true`입니다. 자세한 내용은 [화면 켜짐과 꺼짐](../reference/events.md#화면-켜짐과-꺼짐)을 참고하세요.

## 화면과 keyboard 상태

```ts
const screen = await context.device.status.screen.get();
const keyboard = await context.device.keyboard.get();
```

변화는 event로 받습니다.

```ts
context.events.on("device:status:screen", renderScreenStatus);
context.events.on("device:status:keyboard", ({ visible, height }) => {
  keyboardSpacer.style.height = visible ? `${height}px` : "0";
});
```

이처럼 keyboard 높이를 직접 적용할 때는 [`screen.keyboard.adjust`](../reference/configuration.md#screenkeyboard)를 `nothing`으로 설정합니다. 기본값인 `resize`에서는 Android가 이미 화면을 줄입니다.

## hardware key capture

config에서 초기 key를 정합니다.

```ts
input: {
  capturedKeys: ["VOLUME_UP", "VOLUME_DOWN"],
  captureBack: true,
}
```

runtime에 목록을 교체합니다.

```ts
await context.device.input.captureKeys(["VOLUME_UP"]);
await context.device.input.captureBack(true);
```

`captureKeys()`는 기존 목록에 추가하는 것이 아니라 교체합니다. 지원 key:

```text
BACK | VOLUME_UP | VOLUME_DOWN | POWER | HOME | MENU
```

event를 처리합니다.

```ts
context.events.on("device:key", ({ key, action }) => {
  if (key === "VOLUME_UP" && action === "down") {
    nextScene();
  }
});
```

long press에서 반복되는 Android key event는 Host capture 정책의 영향을 받을 수 있습니다. scene action은 `down`/`up` 중 하나를 선택하고 중복 호출에 안전하게 만듭니다.

## Android back

```ts
await context.device.input.captureBack(true);
```

capture가 활성화되면 `BACK` event를 project에 전달하고 Android 기본 back 동작을 막습니다. project가 이동 또는 admin UI 정책을 명시적으로 처리해야 합니다.

## media volume

```ts
const current = await context.device.audio.getVolume();
await context.device.audio.setVolume(0.5);
```

값은 `0`부터 `1`입니다. Android media stream의 단계 수에 따라 실제 값은 가장 가까운 system step으로 양자화될 수 있습니다.

volume을 임시로 바꿨다가 되돌려야 한다면 이전 값을 project state에 보관하고 적절한 scene 종료 시 복원합니다. Host project cleanup이 project 이전 media volume을 자동 복원한다고 가정하지 마세요.

## 진동

Host는 화면을 길게 누를 때 Android WebView가 내는 짧은 진동을 끕니다. 터치에 진동이 필요하면 아래 API로 직접 재생합니다.

### 단발 진동

`trigger()`는 지정한 duration과 intensity로 단발 진동을 재생합니다.

```ts
await context.device.vibration.trigger(500);
await context.device.vibration.trigger(500, 0.4);
```

첫 번째 인자인 duration은 1 이상의 정수 ms입니다. 두 번째 인자인 intensity는 0보다 크고 1 이하여야 하며 생략하면 `1`입니다.

`play()`에서 `oneShot` 효과를 사용해 같은 진동을 재생할 수 있습니다.

```ts
await context.device.vibration.play({
  kind: "oneShot",
  duration: 500,
  intensity: 0.4,
});
```

### 패턴과 반복

pattern은 진동과 정지 구간을 순서대로 재생합니다.

```ts
await context.device.vibration.play({
  kind: "pattern",
  segments: [
    { duration: 200, intensity: 1 },
    { duration: 100, intensity: 0 },
    { duration: 300, intensity: 0.4 },
  ],
});
```

각 segment의 duration은 1 이상의 정수 ms입니다. intensity는 `0`부터 `1` 사이이며 생략하면 `1`입니다. intensity `0`은 진동하지 않는 정지 구간입니다.

```ts
await context.device.vibration.play({
  kind: "pattern",
  segments: [
    { duration: 200, intensity: 0.8 },
    { duration: 500, intensity: 0 },
  ],
  repeat: true,
});
```

`repeat: true`인 pattern은 전체 segment를 처음부터 반복하며 명시적으로 중단할 때까지 계속됩니다.

### 문자열로 패턴 작성

`vibrationPattern()`은 한 글자를 같은 길이의 구간으로 보고 문자열을 pattern으로 바꿉니다. 한 글자의 기본 길이는 50ms입니다.

```ts
import { vibrationPattern } from "@remixapp/sdk";

const knock = vibrationPattern("fff_ fff__ 999");
await context.device.vibration.play(knock);
```

| 문자 | 의미 |
| --- | --- |
| `1`~`9`, `a`~`f` | 진동 세기입니다. `f`가 최대이고 대문자도 쓸 수 있습니다. |
| `0`, `_` | 멈춥니다. |
| 공백, 줄바꿈 | 무시합니다. 박자별로 띄어 쓸 때 사용합니다. |

이어진 같은 글자는 한 번의 긴 진동이 됩니다. 두 번 나누어 울리려면 `f_f`처럼 사이를 띄웁니다. 다른 글자가 있거나 진동하는 글자가 없으면 예외가 발생합니다.

길이와 반복은 두 번째 인자로 정합니다.

```ts
vibrationPattern("ff__ff", 80);
vibrationPattern("ff__ff", { repeat: true });
vibrationPattern("ff__ff", { frameMs: 80, repeat: true });
vibrationPattern("ff__ff", { duration: 600, repeat: true });
```

| 두 번째 인자 | 의미 |
| --- | --- |
| 숫자 | 한 글자의 길이(ms)입니다. `{ frameMs }`와 같습니다. |
| boolean | 반복 여부입니다. `{ repeat }`와 같습니다. |
| `{ frameMs }` | 한 글자의 길이(ms)입니다. 1 이상의 정수만 쓸 수 있습니다. |
| `{ duration }` | 패턴 전체를 한 번 재생하는 길이(ms)입니다. 글자 수 이상의 정수만 쓸 수 있습니다. |
| `{ repeat }` | 중단할 때까지 반복할지 정합니다. 기본값은 `false`입니다. |

`frameMs`와 `duration`은 함께 쓸 수 없습니다. `duration`이 글자 수로 나누어떨어지지 않으면 글자마다 1ms 이내로 차이를 두어 전체 길이를 맞춥니다. 공백은 글자 수에 넣지 않습니다.

한 글자를 너무 짧게 정하면 모터가 따라가지 못할 수 있습니다. 50ms 정도에서 시작해 실제 기기로 확인하며 줄이세요.

### 프리셋 효과

```ts
await context.device.vibration.play({
  kind: "preset",
  preset: "heavyClick",
});
```

지원하는 preset은 `tick`, `click`, `heavyClick`, `doubleClick`입니다. Android가 기기에 맞는 효과를 제공하면 해당 효과를 사용하고, 사용할 수 없는 환경에서는 Host가 일반 진동 pattern으로 대체합니다.

### 중단과 lifecycle

```ts
await context.device.vibration.stop();
```

`stop()`은 현재 진행 중인 단발, pattern 또는 반복 진동을 중단합니다. 진동 중이 아니어도 성공합니다. 새로운 `play()` 또는 `trigger()` 호출은 기존 진동을 중단하고 새 효과를 재생합니다.

진동 관련 Promise는 실제 진동이 끝났을 때가 아니라 Host가 요청을 처리했을 때 resolve됩니다. 반복 진동은 프로젝트가 unmount되거나 교체될 때 Host가 자동으로 중단합니다.

Android는 화면이 꺼질 때 앱의 진동을 중단합니다. `keepAwake()`로 화면을 유지하는 중이면 Host가 화면을 다시 켠 뒤 반복 진동을 처음부터 다시 재생합니다. 단발 진동과 반복하지 않는 pattern은 다시 재생하지 않습니다.

intensity는 요청 세기입니다. 세기 조절을 지원하지 않는 기기에서는 모든 양수 intensity가 일반 ON 진동으로 처리될 수 있습니다. 기기에 vibrator가 없거나 OS 정책상 진동이 제한되면 실제 feedback이 없을 수 있습니다.

### 개발 서버에서 확인

개발 서버는 미리보기 아래의 막대에 현재 요청한 세기를 표시합니다. 짧은 진동도 볼 수 있도록 가장 강했던 세기를 1초 동안 선으로 남깁니다. preset의 세기는 기기마다 다르므로 대략적인 값입니다.

막대 옆의 **소리**를 켜면 프로젝트가 진동을 울릴 때 같은 리듬과 세기의 소리가 납니다. 브라우저 정책 때문에 페이지를 열고 한 번 이상 클릭한 뒤부터 들립니다.

패턴을 만들 때는 **편집기**를 엽니다. [패턴 문자열](#문자열로-패턴-작성)과 한 글자의 길이를 입력하고 **재생**을 누르면 **소리** 설정과 관계없이 소리로 들려줍니다. 반복 재생 중에 문자열을 고치면 바로 반영됩니다. **복사**를 누르면 `vibrationPattern()` 코드가 복사됩니다.

소리로는 리듬과 상대적인 세기만 확인할 수 있습니다. 실제 느낌은 기기에서 확인하세요.

## 카메라

```ts
const video = document.createElement("video");
container.append(video);
await context.device.camera.attach(video, { facing: "back" });
```

Host가 카메라를 다음과 같이 관리합니다.

- 같은 방향에 렌즈가 여러 개면 초점을 맞출 수 없는 초광각 대신 자동 초점이 되는 주 카메라를 엽니다. 다른 렌즈를 쓰려면 [`list()`와 `id`](../reference/context.md#devicecamera)를 사용합니다.
- 화면이 꺼지면 카메라를 놓고, 다시 켜지면 같은 `<video>`에 자동으로 연결합니다.
- 다른 앱이 카메라를 가져가는 등 연결이 끊기면 다시 시도합니다.
- `<video>`가 문서에서 제거되거나 project가 종료되면 카메라를 끕니다. 먼저 끄려면 반환된 객체의 `stop()`을 호출합니다.

재연결하면 `video.srcObject`가 새 stream으로 바뀝니다. 화면을 캡처할 때는 stream을 보관하지 말고 `<video>`를 canvas에 그립니다. 전면 카메라를 거울처럼 보이게 하려면 CSS로 `transform: scaleX(-1)`을 적용합니다.

개발 서버에서는 브라우저의 카메라 권한이 필요하며 `localhost` 또는 HTTPS 주소에서만 동작합니다.

## 오류 처리

device action은 Promise를 반환합니다. 연속 action에서 어느 단계가 실패했는지 남깁니다.

```ts
async function prepareScene(context: RemixAppContext): Promise<void> {
  await context.device.screen.setAutoBrightness(false);
  await context.device.screen.setBrightness(0.8);
  await context.device.audio.setVolume(0.6);
}

void prepareScene(context).catch((error) => {
  console.error("Failed to prepare scene", error);
});
```

browser 개발 Host는 가능한 동작을 simulation합니다. vibration의 duration, pattern과 반복 흐름은 확인할 수 있지만 intensity와 preset은 브라우저 기능에 맞춰 근사합니다. 실제 system brightness, 정확한 timeout, kiosk, hardware key, volume step과 vibration은 Android 기기에서 검증합니다.

## 관련 문서

- [프로젝트 설정](../reference/configuration.md)
- [RemixAppContext](../reference/context.md)
- [이벤트와 상태](../reference/events.md)
- [nativeEvents](../reference/native-events.md)
- [Android Host 개발](../internals/android-development.md)
