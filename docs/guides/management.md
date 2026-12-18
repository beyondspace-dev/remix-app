# Desktop Manager와 현장 운영

보관함 예제를 처음 연결한다면 [PC에서 힌트 보내기](../getting-started/locker/04-hint.md)를, 이미 연결된 기기를 운영한다면 [회차별 운영 절차](locker-operations.md)를 참고하세요.

## 첫 연결

1. [Desktop Manager 설치](../getting-started/locker/03-install.md#pc에-desktop-manager-설치하기)를 마친 뒤 **remixApp Manager**를 실행합니다. MQTT 브로커는 별도로 준비합니다.
2. 설정에서 외부 브로커의 `mqtts://호스트:8883` 주소, 사이트 ID와 관리자 계정을 입력하고 저장한 다음 연결합니다. Android도 같은 주소에 접속할 수 있어야 합니다. 인증서의 호스트 이름과 신뢰 체인을 확인하세요. 인증 정보 없는 `mqtt://`는 격리된 개발망에서만 사용합니다.
3. 개발자 옵션과 USB 디버깅이 켜진 기기를 연결하고 **ADB · 배포**에서 Host를 설치합니다. Device Owner 설정은 초기 등록할 전용 기기에서만 선택합니다. 사용하는 Host는 현재 소스와 같은 관리 프로토콜을 지원해야 합니다.
4. **기기 등록**에서 고유한 기기 ID, 표시 이름, 그룹 ID와 기기 전용 계정을 등록합니다. 브로커 계정은 별도로 발급합니다. 관리자 자격 증명은 기기로 전송하지 않습니다. 등록 정보는 ADB 로컬 소켓으로 보내며 Android Keystore 키로 암호화해 보관합니다.
5. **ADB · 배포**에서 패키지를 선택합니다. 여러 기기를 선택해 같은 패키지를 전송할 수 있습니다. `mounted`는 mount가 완료됐다는 의미입니다. `needsConfiguration`이면 상세 화면의 상수 조회에서 필수 값을 넣습니다. `installed`는 구형 Host에서 설치까지만 확인한 경우입니다.
6. **기기 현황**에서 새 하트비트와 프로젝트 실행, 게임 MQTT 구독 상태를 확인하고 USB를 분리합니다. 기기 식별 버튼으로 표시 이름과 실제 장치를 대조하세요. 기기 이름을 눌러 상세 화면에서 밝기, 음량, 상태 및 운영 로그를 조회합니다. 화면 확인은 요청할 때 WebView의 JPEG 한 장을 가져옵니다. 보안 화면과 영상은 표시되지 않을 수 있습니다.

창을 닫으면 브로커에 연결된 동안 트레이에서 계속 실행됩니다. 완전히 종료하려면 트레이 메뉴를 사용합니다. 로컬 SQLite에 최근 이벤트 요약 10,000건을 보관합니다. 세부 내용에 비밀번호, 개인 정보, 게임 정답을 포함하지 마세요. 장치 설정 백업은 공개된 Constants 오버라이드만 담습니다. 복원 전에 설정값과 대상 프로젝트를 확인하세요. 저장하면 프로젝트가 재시작되므로 변경 후 상수를 다시 조회하세요.

## 브로커 권한과 상태

사이트와 기기 ID는 영문, 숫자, 점, 밑줄, 하이픈을 1~128자 사용합니다. 관리 Topic의 접두사는 `remixapp/v1/{siteId}/devices/{deviceId}/`입니다.

| 상대 경로 | 기기 권한 | 관리자 권한 | 보존 |
| --- | --- | --- | --- |
| presence, state/device, state/runtime, state/project, capabilities | 발행 | 구독 | 최신 값 |
| heartbeat, events, logs, responses | 발행 | 구독 | 없음 |
| commands/host, commands/project | 구독 | 발행 | 없음 |
| commands/admin | 구독 | 관리자만 발행 | 없음 |

브로커 ACL에서 각 기기 계정은 자기 경로만 허용하고 게임 계정에는 관리 경로를 허용하지 마세요. 기기는 세 명령 토픽 모두 QoS 1로 구독할 수 있어야 합니다. 운영자는 commands/host와 commands/project만 발행하고 조회 전용 계정은 세 경로 모두 발행을 금지합니다. 설정 변경, 이전 패키지 복원, 다시 로드는 commands/admin으로 보내며 Android에서 토픽을 검증합니다. 동일 사이트의 응답에는 화면 이미지와 진단 정보도 포함되므로 해당 자료를 볼 수 있는 계정에만 구독 권한을 주세요.

관리자 모드에서 해당 PC의 역할에 맞는 브로커 계정을 먼저 설정합니다. 종료 후 PowerShell에서 `$env:REMIX_MANAGER_ROLE = "operator"` 또는 `"viewer"`로 지정하고 같은 창에서 `& '설치 폴더\remixApp Manager.exe'`를 실행하세요. 설치 폴더는 실제 경로로 바꾸세요. 기본값은 `admin`입니다. 운영자와 조회 전용 모드는 ADB와 설정 변경을 막고 조회 전용 모드는 명령 전송도 막습니다. PC 환경 변수는 실수 방지용이므로 실제 권한은 브로커 ACL과 운영체제 계정으로 제한하세요. CLI에도 동일한 ACL을 적용하세요.

기기는 5초 간격으로 하트비트를 보냅니다. 온라인 표시와 하트비트의 bootId가 같아야 합니다. 기본 유효 기간은 15초입니다. 상태는 변경 시와 60초 주기로 동기화합니다. 프로젝트가 멈추거나 게임용 MQTT 구독이 실패해도 관리 연결은 독립적으로 동작합니다. 연결 자체가 끊긴 동안의 명령은 재생하지 않습니다.

명령은 QoS 1, retain=false로 기기마다 발행합니다. ID, 프로젝트, 런타임, 회차, 발행 시각과 유효 시간(일반적으로 5초)을 검증합니다. 기기가 PC보다 3초 넘게 느리거나 전송 지연을 포함해 유효 시간을 초과하면 거절됩니다. PC와 기기의 자동 시각 설정을 확인하세요. 중복 방지는 프로세스 메모리의 최근 512개 결과에 적용됩니다. 수신 확인인 `accepted`와 실행 결과인 `completed`를 구분합니다. 시간 초과 시 실행됐을 가능성이 있으므로 상태를 조회한 뒤 재시도하세요. 그룹 요청은 기기별 결과를 확인합니다.

## 프로젝트 SDK

```ts
context.manager.state.set({ scene: "lobby" });
context.manager.commands.register("scene", {
  label: "화면 이동",
  parameters: { label: { type: "string", required: true } },
  execution: "wake-and-run",
  async handler({ label }, signal) {
    if (typeof label !== "string") throw Error("장면 이름 필요");
    signal.throwIfAborted();
    container.textContent = label;
    context.manager.state.patch({ scene: label });
    context.manager.events.emit("scene.changed", label);
  },
});
```

기본 실행 정책은 `require-active`입니다. `wait-until-active`는 화면 활성화를 기다립니다. `wake-and-run`은 화면 깨우기를 먼저 요청합니다. 비동기 작업에는 전달받은 AbortSignal을 사용합니다. 상태는 JSON 값으로 구성하고 작은 요약만 공개하세요. 전역 명령은 임의 코드 실행을 지원하지 않습니다.

- `context.session.start(id)`, `.end()`, `.reset()`, `.on("started" | "ended" | "reset", fn)`과 `id`, `state`, `startedAt`, `elapsed`를 제공합니다. 프로젝트를 다시 마운트하면 대기 상태로 돌아갑니다.
- `context.storage.session`, `.project`, `.device`는 get, set, has, remove, clear를 제공합니다. session은 회차 시작·종료·초기화와 프로젝트 시작 시 비웁니다. project는 projectId별로 분리합니다. device는 같은 Host 저장소를 공유합니다. 신뢰하는 콘텐츠용 WebView 저장소로 비밀 정보를 두지 마세요.
- `context.audio`의 preload, play, pause, resume, stop, stopAll, fadeIn, fadeOut은 프로젝트 resources 상대 경로를 받습니다. 페이드 시간은 밀리초입니다. 브라우저와 WebView의 오디오 정책이 적용됩니다. unmount 시 자동 정리됩니다.
- 개발 Host는 Constants, 배터리, 충전, 네트워크, MQTT 수신과 규칙 실행을 모의합니다. Record와 Save로 입력을 기록한 후 Replay로 재생합니다. 실제 테스트 서버는 WebSocket MQTT 주소를 직접 입력해 연결합니다.

## 운영자 복구

기본 관리자 키는 볼륨 두 개를 3초 동안 함께 누르는 방식입니다. 관리자 화면에서 키 조합, PIN, 화면 정지 감시와 Device Owner 부팅 실행을 설정합니다. PIN 변경 시 기존 PIN 확인 후 새 PIN을 비우면 해제됩니다. 프로젝트 실행 중 2분 동안 조작하지 않으면 패널을 닫습니다. 감시를 켜면 활성 화면에서 60초 동안 프로젝트 응답이 없을 때 Activity를 다시 만듭니다. 재시도 간격은 5분 이상입니다.

새 프로젝트의 CSS, 모듈, mount 제한 시간은 각각 10초, 15초, 30초입니다. 이전 정상 버전이 있으면 실행 실패 또는 시험 실행 중 종료된 뒤 다음 기동에서 복구합니다. 첫 설치에는 복구 대상이 없습니다. 설정 대기는 실패로 처리하지 않습니다. 수동 복원은 이전 슬롯을 소비합니다. 외부 장치나 서버에 이미 전달한 동작은 취소되지 않습니다.

## 현장 투입 전 점검

1. 테스트 기기와 별도 사이트 계정으로 먼저 연결합니다. 조회 전용 계정에서 명령 발행이 거절되는지 브로커 ACL도 확인합니다.
2. [보관함 예제](../getting-started/locker/04-hint.md)를 배포합니다. `hint` 명령을 보내고 완료 응답과 공개 상태 `hintVisible`을 대조합니다.
3. 기기 Wi-Fi를 끊고 하트비트 만료 후 명령이 건너뛰어지는지 확인합니다. 다시 연결한 뒤 이전 명령이 재생되지 않아야 합니다.
4. 게임용 MQTT를 사용한다면 테스트 프로젝트의 브로커 주소와 방 ID를 설정하고 구독 준비 상태와 설정 재조회 결과를 확인합니다.
5. 회차 시작과 종료, 초기화, 관리자 PIN과 수동 복원을 순서대로 시험합니다. 실제 방에서는 기기별 화면 잠금, 절전, 충전 상태와 공유기 재시작 후 재연결까지 확인하세요.
