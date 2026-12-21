# 프로젝트 설정

`remix.config.ts` 또는 `remix.config.js`는 프로젝트의 source config입니다. CLI가 개발 서버와 빌드 시 이 파일을 읽고, Android Host가 사용하는 `project.json`으로 정규화합니다.

## 기본 예제

```ts
import { defineConfig } from "@remixapp/sdk/config";

export default defineConfig({
  name: "remixapp-test",
  projectId: "remixapp-test",
  version: "0.1.0",
  entry: "src/index.ts",
  styles: ["src/style.css"],
  kiosk: true,
  screen: {
    keepOn: true,
    immersive: true,
    hideSystemBars: true,
    orientation: "portrait",
    timeout: 30000,
    keyboard: {
      adjust: "resize",
      state: "hidden",
    },
  },
  input: {
    capturedKeys: ["VOLUME_UP", "VOLUME_DOWN"],
    captureBack: true,
  },
});
```

`defineConfig`는 TypeScript 추론을 제공하며 값을 런타임에서 변환하지는 않습니다.

## 최상위 필드

| 필드           | 타입                     | 필수   | 설명                                                                                                     |
| -------------- | ------------------------ | ------ | -------------------------------------------------------------------------------------------------------- |
| `name`         | `string`                 | 예     | manifest의 프로젝트 이름과 출력 파일명에 사용합니다.                                                     |
| `projectId`    | `string`                 | 아니요 | 기기별 프로젝트 데이터의 안정적인 식별자입니다. 생략하면 `name`을 사용하고 빌드 시 warning을 출력합니다. |
| `version`      | `string`                 | 예     | semantic version이며 manifest와 출력 파일명에 사용합니다.                                                |
| `entry`        | `string`                 | 예     | 프로젝트 루트 기준 entry module 경로입니다.                                                              |
| `styles`       | `string[]`               | 아니요 | 프로젝트 루트 기준 CSS 경로입니다. 작성 순서를 보존합니다.                                               |
| `kiosk`        | `boolean`                | 아니요 | 시작 시 Host에 kiosk 동작을 요청합니다.                                                                  |
| `screen`       | `object`                 | 아니요 | 시작 시 적용할 화면 및 soft keyboard 정책입니다.                                                         |
| `input`        | `object`                 | 아니요 | hardware key와 Android back key 정책입니다.                                                              |
| `mqtt`         | `object`                 | 아니요 | native runtime이 소유할 고정 MQTT 연결과 구독입니다.                                                     |
| `nativeEvents` | `object`                 | 아니요 | Activity 상태에 따라 평가할 event-action 규칙입니다.                                                     |
| `constants`    | `Record<string, object>` | 아니요 | Host가 기기별로 저장하는 문자열 설정의 정의입니다.                                                       |
| `types`        | `boolean \| object`      | 아니요 | 프로젝트 코드에서 constants와 resources 경로를 타입으로 검사할지 정합니다.                                |
| `vite`         | Vite config              | 아니요 | 프로젝트별 Vite 설정입니다.                                                                              |

`entry`와 `styles`는 절대 경로가 아닌 프로젝트 상대 경로여야 합니다. `styles`에 명시한 파일이 없으면 빌드가 실패합니다.

현재 Android Host는 `kiosk`를 생략하면 활성화 요청으로, `input.captureBack`을 생략하면 back capture 활성화 요청으로 처리합니다. 의도를 분명히 하고 Host version 차이의 영향을 줄이려면 project config에 두 값을 명시하는 것을 권장합니다.

`projectId`는 표시 이름이나 package version과 독립적인 저장 식별자입니다. 프로젝트 업데이트 후에도 기기별 설정을 유지하려면 처음부터 명시하고 이후 버전에서 변경하지 않는 것을 권장합니다. 자세한 저장 규칙은 [Constants](constants.md)를 참고하세요.

## screen

| 필드              | 타입                     | 설명                                                                                                                                                 |
| ----------------- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `keepOn`          | `boolean`                | 프로젝트 실행 중 화면을 켜진 상태로 유지하도록 요청합니다.                                                                                           |
| `autoBrightness`  | `boolean`                | Android 자동 밝기를 사용할지 지정합니다. 지정하지 않으면 Host는 결정적인 밝기 동작을 위해 기본적으로 비활성화합니다.                                 |
| `immersive`       | `boolean`                | immersive mode를 요청합니다.                                                                                                                         |
| `hideSystemBars`  | `boolean`                | Android system bar 숨김을 요청합니다.                                                                                                                |
| `blockSystemBars` | `boolean`                | 화면 가장자리를 쓸어도 system bar가 나타나지 않게 합니다. 기본값은 `true`입니다. 아래 [screen.blockSystemBars](#screenblocksystembars)를 참고하세요. |
| `orientation`     | `RemixScreenOrientation` | 프로젝트 실행 중 화면 방향 정책입니다.                                                                                                               |
| `designWidth`     | `number`                 | 프로젝트를 디자인한 화면 너비입니다. 아래 [screen.designWidth](#screendesignwidth)를 참고하세요.                                                     |
| `timeout`         | `number`                 | 화면 꺼짐 시간 요청값이며 단위는 ms입니다. 기기 정책에 따라 Host가 보정하거나 무시할 수 있습니다.                                                    |
| `keyboard`        | `object`                 | soft keyboard의 layout 및 초기 표시 상태입니다.                                                                                                      |

지원하는 `orientation` 값은 다음과 같습니다.

```text
portrait | landscape | reversePortrait | reverseLandscape
sensor | fullSensor | locked | unspecified
```

### screen.blockSystemBars

화면 위나 아래 가장자리를 쓸면 Android는 숨겨 둔 상태 표시줄과 내비게이션 버튼을 잠깐 보여 줍니다. 키오스크에서는 Host가 이를 바로 다시 숨깁니다. 쓸기 터치는 프로젝트에 그대로 전달됩니다.

```ts
screen: {
  blockSystemBars: false,
},
```

`false`로 지정하면 쓸었을 때 system bar가 몇 초 동안 나타납니다. 다음 조건을 모두 만족할 때만 작동합니다.

- Android 12 이상입니다.
- 키오스크 잠금이 실제로 걸려 있습니다. Device Owner가 아닌 기기에서는 작동하지 않습니다.
- `immersive`와 `hideSystemBars`가 켜져 있습니다. 둘 다 생략하면 `kiosk` 값을 따릅니다.
- 관리자 화면과 키보드가 열려 있지 않습니다.

### screen.designWidth

Figma 같은 디자인 도구의 프레임 너비를 적으면 디자인의 수치를 CSS `px`에 그대로 쓸 수 있습니다.

```ts
screen: {
  designWidth: 360,
}
```

Host는 어떤 기기에서든 프로젝트를 이 너비로 배치하고 화면에 맞게 확대하거나 축소합니다. `innerWidth`, `100vw`, media query도 이 너비를 따릅니다. 지정하지 않으면 기기의 CSS 너비를 그대로 사용하므로, 같은 `px` 값이 기기마다 화면에서 차지하는 비율이 다릅니다.

- 높이는 기기의 화면 비율에 따라 달라집니다. 세로 배치는 `100vh`나 flex로 늘어날 수 있게 만드세요.
- 화면을 회전하면 회전한 뒤의 너비가 `designWidth`가 됩니다. `orientation`을 고정해 사용하는 것을 권장합니다.
- `clientX`, `getBoundingClientRect()`, `offsetWidth`는 모두 `designWidth` 기준이라 서로 맞습니다.
- `movementX`, `screenX`, `screen.width`는 확대하기 전 기기 기준입니다. 드래그 거리는 `clientX`의 차이로 계산하세요.
- `devicePixelRatio`에는 확대 배율이 들어 있지 않습니다. canvas 크기는 [`context.device.screen.getPixelRatio()`](context.md#devicescreen)로 계산하세요.
- [Native events](native-events.md) 규칙이 받는 keyboard `height`는 확대하기 전 값입니다. `context`로 읽는 값은 `designWidth` 기준입니다.

Host는 Android의 글자 크기 설정을 프로젝트에 적용하지 않습니다. 글자 크기는 항상 CSS에 적은 값을 따릅니다.

### screen.keyboard

| 필드     | 값                                                                  | 설명                                                                          |
| -------- | ------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `adjust` | `resize`, `pan`, `nothing`                                          | keyboard가 보일 때 프로젝트 화면을 조정하는 방식입니다. 기본값은 `resize`입니다. |
| `state`  | `unspecified`, `hidden`, `alwaysHidden`, `visible`, `alwaysVisible` | Android에 요청할 keyboard 표시 상태입니다.                                    |

`adjust`는 Android native에서 처리합니다.

| 값        | keyboard가 보일 때                                                                                   |
| --------- | ---------------------------------------------------------------------------------------------------- |
| `resize`  | 프로젝트 화면이 keyboard 위 영역으로 줄어듭니다. `innerHeight`와 `100vh`가 바뀌고 `resize` event가 발생합니다. |
| `pan`     | 화면 크기는 그대로이고, 입력 중인 요소가 보이도록 화면 전체가 위로 이동합니다.                       |
| `nothing` | 화면이 바뀌지 않고 keyboard가 프로젝트 위를 덮습니다.                                                |

## input

```ts
input: {
  capturedKeys: ["VOLUME_UP", "VOLUME_DOWN"],
  captureBack: true,
}
```

`capturedKeys`에 포함된 hardware key는 `context.events.on("device:key", ...)`으로 전달됩니다. `captureBack`은 Android back key를 프로젝트가 처리하도록 Host에 요청합니다. 실행 중에는 `context.device.input.captureKeys()`와 `captureBack()`으로 값을 바꿀 수도 있습니다.

## constants

Constants는 프로젝트가 문자열 설정 이름을 예약하고 Android Host에서 기기별 override를 저장하는 기능입니다.

```ts
constants: {
  deviceId: { required: true },
  brokerHost: { default: "192.168.0.10" },
  roomLabel: {},
},
```

`default`와 `required`는 모두 선택사항이며 `required`의 기본값은 `false`입니다. `required: true`여도 `default`가 있으면 기본값으로 실행할 수 있습니다. `default`가 없고 required인 항목에 기기 override도 없을 때만 Host가 프로젝트 시작을 보류하고 설정 UI를 표시합니다.

`screen`, `input`, `mqtt`, `nativeEvents` 내부 문자열에서는 `{{Constants.deviceId}}` 형식으로 최종 값을 참조할 수 있습니다. 프로젝트 코드에서는 `context.constants.deviceId`로 읽습니다. 전체 ID 규칙, 치환 범위, 저장 수명과 dev 환경 제한은 [Constants 레퍼런스](constants.md)를 참고하세요.

## types

CLI는 constants와 `resources/`의 파일 목록을 `.remix/types.d.ts`에 타입으로 적습니다. 이 파일을 `tsconfig.json`의 `include`에 넣으면 편집기에서 바로 자동 완성되고 잘못된 이름이 오류로 표시됩니다.

```ts
types: {
  constants: true,
  resources: false,
}
```

| 값 | 설명 |
| --- | --- |
| `true` | 둘 다 검사합니다. 기본값입니다. |
| `false` | 둘 다 검사하지 않습니다. |
| `{ constants, resources }` | 각각 정합니다. 생략한 항목은 검사합니다. |

이 값을 바꾼 뒤에는 개발 서버를 다시 시작하거나 `remix-cli types`를 실행합니다. 타입에만 영향을 주며 빌드 결과는 같습니다.

## mqtt

MQTT 연결과 topic 구독은 source config에 고정해서 선언합니다.

```ts
mqtt: {
  connections: {
    primary: {
      url: "mqtts://broker.example.com:8883",
      username: "device-user",
      password: "device-password",
      keepAliveSeconds: 30,
      cleanSession: true,
      reconnect: true,
      subscriptions: [
        { filter: "devices/+/commands", qos: 1 },
      ],
    },
  },
}
```

연결 이름에는 영문자, 숫자, `_`, `-`만 사용할 수 있습니다. URL은 `mqtt://` 또는 `mqtts://` 형식이어야 하며 자격증명은 URL이 아니라 별도 필드에 둡니다. `password`는 `username`과 함께 사용해야 합니다.

기본값은 `keepAliveSeconds: 30`, `cleanSession: true`, `reconnect: true`, subscription `qos: 0`입니다. `clientId`를 생략하면 Host가 안정적인 값을 생성합니다.

> `username`과 `password`는 빌드된 `project.json`에 기록됩니다. `.remixprj`에 포함된 보호되지 않은 설정값이며 secret 저장소가 아닙니다.

runtime에서는 연결을 추가하거나 구독을 변경하지 않습니다. 선언된 연결의 상태를 확인하고 publish할 수 있습니다.

```ts
await context.mqtt.publish("primary", "devices/kiosk-1/state", "ready", {
  qos: 1,
  retain: true,
});
```

## nativeEvents

`nativeEvents`는 native event를 조건과 비교하여 action을 순서대로 실행합니다. 각 rule의 `activityState`로 실행할 Activity 상태를 제한할 수 있으며 기본값은 `always`입니다.

```ts
nativeEvents: {
  rules: [
    {
      on: "device:status:battery",
      activityState: "inactive",
      when: {
        level: { lte: 0.15 },
        charging: false,
      },
      actions: [
        { type: "device.screen.wake" },
        {
          type: "device.vibration.play",
          args: {
            kind: "oneShot",
            duration: 500,
          },
        },
      ],
      expiresIn: 10000,
    },
  ],
}
```

`activityState`는 `inactive`, `resumed`, `always` 중 하나이며 생략하면 `always`입니다. `when`의 key는 event payload의 dot path입니다. 값 직접 비교 외에 `eq`, `ne`, `gt`, `gte`, `lt`, `lte`, `in`, `contains`, `exists` matcher를 사용할 수 있습니다. `actions`는 비어 있을 수 없으며 `expiresIn`을 지정하면 1 이상의 정수 ms여야 합니다. WebView action은 화면이 꺼져 있어도 바로 전달하며, `waitForResume: true`를 지정하면 Activity가 resume될 때까지 보류합니다.

`host.panel.buttons.set`처럼 callback을 포함하는 context 전용 기능은 `nativeEvents` action으로 사용할 수 없습니다.

## vite

```ts
vite: {
  define: {
    __ROOM_ID__: JSON.stringify("airport-a"),
  },
}
```

CLI는 사용자 Vite 설정을 병합하지만 `.remixprj` 계약을 유지하기 위해 output directory, entry 정규화, relative base 같은 설정을 덮어쓸 수 있습니다. 빌드 결과의 고정 경로를 Vite 설정으로 변경하려고 하지 마세요.

## source config와 project.json

`remix.config.ts`는 build-time 파일이며 `.remixprj`에 그대로 들어가지 않습니다. CLI는 다음 값을 자동으로 추가하거나 정규화합니다.

- `formatVersion`
- `runtimeApiVersion`
- 진단용 `builtWith.cli`, `builtWith.sdk`
- `entry: "src/index.js"`
- `styles: ["src/style.css"]`
- `constants` 정의와 지원되는 runtime config의 Constant template
- MQTT 및 native event 기본값

프로젝트에서 `project.json`을 직접 작성하거나 자동 생성 필드를 source config에 추가하지 마세요.

## 관련 문서

- [빠른 시작](../getting-started/quick-start.md)
- [아키텍처](../concepts/architecture.md)
- [RemixAppContext](context.md)
- [Constants](constants.md)
- [MQTT](mqtt.md)
- [nativeEvents](native-events.md)
- [프로젝트 패키지](../concepts/project-package.md)
