# remix-cli

`@remixapp/cli`가 제공하는 `remix-cli`는 프로젝트 개발 서버 실행, `.remixprj` 빌드와 Android 개발 기기 배포를 담당합니다.

생성된 프로젝트에서는 package script로 실행하는 것이 일반적입니다.

```sh
npm run dev
npm run build
npm run deploy
```

## 명령 요약

| 명령               | 설명                                                  |
| ------------------ | ----------------------------------------------------- |
| `remix-cli dev`    | 브라우저 개발 Host와 Vite 개발 서버를 실행합니다.     |
| `remix-cli build`  | source config를 검증하고 `.remixprj`를 만듭니다.      |
| `remix-cli types`  | 프로젝트의 constants와 resources 타입을 만듭니다.     |
| `remix-cli deploy` | 프로젝트를 빌드하고 연결된 Android Host에 설치합니다. |

`--cwd <path>`는 dev, build, types, deploy에서 프로젝트 루트를 지정합니다. 생략하면 현재 작업 디렉터리를 사용합니다.

## 프로젝트 생성

`npm create @remixapp -- --name demo --version 0.1.0 --template svelte`로 시작합니다. 기본값인 `vanilla`와 Svelte 5 기반 `svelte`, 다이얼 화면이 있는 `phone`, 기기별 브로커와 방 ID를 설정할 수 있는 `mqtt`를 지원합니다. MQTT 예제의 주소와 토픽을 사용 환경에 맞게 바꿔 주세요.

## 현장 기기 조회와 명령

USB로 연결한 기기는 등록하거나 환경 변수를 지정하지 않아도 바로 사용할 수 있습니다. 기기 ID는 `remix-cli devices`로 확인합니다. `REMIX_BROKER`를 지정하면 USB 대신 브로커로 연결된 기기를 사용합니다.

무선으로 사용하려면 [기기를 등록](../guides/management.md)하고 환경 변수 `REMIX_BROKER`, `REMIX_SITE`를 지정합니다. 인증 시 mqtts 주소와 `REMIX_USERNAME`, `REMIX_PASSWORD`를 사용합니다. 비밀번호는 명령 기록이나 소스에 남기지 마세요.

```powershell
$env:REMIX_BROKER = "mqtts://broker.example.com:8883"
$env:REMIX_SITE = "site1"
remix-cli devices
remix-cli status --device phone1
remix-cli monitor --group room1
remix-cli command host.diagnostics --device phone1
remix-cli command scene --project --device phone1 --args '{"label":"lobby"}'
remix-cli reset --device phone1
```

`monitor`는 Ctrl+C로 종료합니다. 명령과 초기화에는 대상 한 종류를 지정합니다. 그룹 명령은 발견된 구성원별로 전송합니다. 상태 조회와 달리 초기화는 현재 회차와 화면을 변경하므로 대상 ID를 확인하세요.

## dev

```text
remix-cli dev [--cwd <path>] [--host [host]] [--port <port>] [--open]
```

| 옵션            | 설명                                                         |
| --------------- | ------------------------------------------------------------ |
| `--cwd <path>`  | 프로젝트 루트입니다.                                         |
| `--host`        | network interface에서 접근할 수 있도록 Vite server를 엽니다. |
| `--host <host>` | bind할 host 주소를 직접 지정합니다.                          |
| `--port <port>` | 0보다 큰 정수 port를 지정합니다.                             |
| `--open`        | 터치 입력을 쓸 수 있는 Chrome 또는 Edge 창을 따로 엽니다.    |

```sh
remix-cli dev --host 0.0.0.0 --port 5173 --open
```

### 화면 끄고 켜기

**기기 조작 → 화면**에서 **끔**과 **켬**을 누르면 기기 화면을 껐다 켤 때의 동작을 확인할 수 있습니다. 프로젝트는 실제 기기와 같은 순서로 다음 신호를 받습니다.

| 동작 | 순서                                                                                                                                                                          |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 끔   | `project:lifecycle`의 `paused` → `visibilitychange`(`document.hidden`이 `true`) → `device:screen:off` → `device:status:screen`의 `interactive: false`                                                |
| 켬   | `device:screen:on` → `device:status:screen`의 `interactive: true` → `project:lifecycle`의 `resumed` → `visibilitychange`(`document.hidden`이 `false`) → `device:status:screen`의 `interactive: true` |

- 꺼져 있는 동안 미리보기는 어둡게 보이고 터치와 기기 버튼을 받지 않습니다. `requestAnimationFrame`은 멈추고 `context.device.camera`는 카메라를 놓습니다.
- 프로젝트나 규칙이 `device.screen.wake`를 실행하면 **켬**으로 바뀝니다. `keepAwake()`로 유지하는 동안 **끔**을 누르면 잠시 후 다시 켜집니다.
- **자동 화면 꺼짐**을 켜면 `screen.timeout`이나 `setTimeout()`으로 정한 시간 동안 터치와 키 입력이 없을 때 화면을 끕니다. `keepOn`이나 `keepAwake()`로 유지하는 동안에는 끄지 않습니다. 기본은 꺼져 있고, 켠 상태는 브라우저에 저장됩니다.
- 실제 기기에서는 제조사와 정책에 따라 더 늦게 꺼질 수 있습니다.
- 타이머, CSS 애니메이션과 영상은 실제 기기와 달리 느려지거나 멈추지 않습니다.

개발 Host는 실제 Android 기기와 완전히 같지 않습니다. UI와 context 호출 흐름은 브라우저에서 빠르게 확인하고, kiosk, hardware key, 실제 밝기·볼륨·진동과 native lifecycle은 Android Host에서 검증하세요.

## build

```text
remix-cli build [--cwd <path>] [--unpack]
```

기본 빌드는 다음 파일을 생성합니다.

```text
dist/<name>-<version>.remixprj
```

CLI는 다음 작업을 수행합니다.

1. `remix.config.ts` 또는 `remix.config.js`를 찾고 검증합니다.
2. entry와 configured style이 존재하는지 확인합니다.
3. Vite로 JavaScript, CSS와 import asset을 빌드합니다.
4. 결과 entry와 style을 `src/index.js`, `src/style.css`로 정규화합니다.
5. source의 `resources/`를 경로와 이름을 유지하여 복사합니다.
6. `project.json`을 작성하고 `.remixprj` ZIP archive를 만듭니다.

config에 `projectId`가 없으면 빌드는 계속 진행하지만 프로젝트 `name`을 기기별 데이터 식별자로 사용한다는 warning을 출력합니다.

`--unpack`은 ZIP 대신 archive와 동일한 구조의 디렉터리를 생성합니다.

```sh
remix-cli build --unpack
```

manifest, CSS 병합, asset 또는 resources 복사 문제를 확인할 때 사용합니다.

## types

```text
remix-cli types [--cwd <path>]
```

[constants와 resources 경로를 검사하는 타입](configuration.md#types)을 `.remix/types.d.ts`에 만듭니다. `dev`와 `build`도 이 파일을 만들므로, 프로젝트를 새로 받은 직후나 CI처럼 타입 검사만 실행할 때 사용합니다. 새로 만든 프로젝트의 `typecheck` script에는 이미 들어 있습니다.

## deploy

```text
remix-cli deploy [--cwd <path>] [--device <serial>] [--no-build] [--legacy]
```

| 옵션                | 설명                                                              |
| ------------------- | ----------------------------------------------------------------- |
| `--device <serial>` | `adb devices`에 표시되는 Android device serial입니다.             |
| `--no-build`        | 새로 빌드하지 않고 `dist/<name>-<version>.remixprj`를 사용합니다. |
| `--legacy`          | 개발용 Host의 기존 `run-as` 배포 경로를 사용합니다.               |

기본적으로 deploy는 프로젝트를 먼저 빌드합니다. 그 뒤 ADB port forwarding으로 Host의 로컬 deploy socket에 package stream을 전송하고, SHA-256을 확인한 다음 active project를 교체합니다. 지원하는 Host에서는 실행 결과까지 확인합니다. `mounted`는 실행 성공, `needsConfiguration`은 설정 대기, `rolledBack`은 복구를 뜻합니다. 구형 Host의 `installed` 응답은 설치까지만 보장합니다.

```sh
remix-cli deploy --device R3CN30ABCDE
```

### deploy 사전 조건

- Android Host가 기기에 설치되어 있어야 합니다.
- USB debugging 또는 접근 가능한 ADB 연결이 필요합니다.
- `adb devices`에서 기기가 `device` 상태로 보여야 합니다.
- stream deploy server가 포함된 최신 Host가 필요합니다. 이전 debuggable Host는 `--legacy`로만 배포할 수 있습니다.

기기가 여러 대이고 `--device`를 생략하면 CLI가 번호 목록을 표시하고 선택을 요청합니다. 비대화형 환경이나 자동화에서는 `--device`를 명시하세요.

`--no-build`를 사용했는데 config의 현재 name/version에 해당하는 package가 `dist/`에 없으면 실패합니다. 소스가 변경된 뒤 `--no-build`를 사용하면 이전 build를 배포할 수 있습니다.

## ADB 탐색

CLI는 `REMIXAPP_ADB`, `ADB`, `ANDROID_HOME`, `ANDROID_SDK_ROOT`, Windows의 Android SDK 기본 위치 등을 사용해 ADB를 찾습니다. 자동 탐색이 실패하면 실행 파일을 명시할 수 있습니다.

PowerShell:

```powershell
$env:REMIXAPP_ADB = "C:\Android\platform-tools\adb.exe"
npm run deploy
```

## 오류 해석

| 오류 유형                   | 먼저 확인할 것                                                       |
| --------------------------- | -------------------------------------------------------------------- |
| config를 찾지 못함          | `--cwd`가 `remix.config.ts/js`가 있는 디렉터리인지 확인합니다.       |
| entry/style 없음            | config의 상대 경로와 실제 파일명을 확인합니다.                       |
| generated JS entry 없음     | Vite output을 바꾸는 사용자 설정을 확인합니다.                       |
| Android device 없음         | `adb devices`와 USB debugging 승인을 확인합니다.                     |
| package 없음과 `--no-build` | `npm run build` 후 다시 배포합니다.                                  |
| deploy server 시간 초과     | 최신 Host 설치 여부와 `adb forward` 지원 여부를 확인합니다.          |
| `--legacy`의 `run-as` 실패  | debuggable Host인지 확인하거나 기본 stream deploy를 사용합니다.      |

## 관련 문서

- [빠른 시작](../getting-started/quick-start.md)
- [Android Host로 배포](../getting-started/deploy-to-android.md)
- [프로젝트 설정](configuration.md)
- [Constants](constants.md)
- [아키텍처](../concepts/architecture.md)
- [프로젝트 패키지](../concepts/project-package.md)
- [문제 해결](../guides/troubleshooting.md)
