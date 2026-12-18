# 4. PC에서 보관함에 힌트 보내기

플레이어가 숫자를 입력하던 중에 운영자가 **힌트 표시**를 누르면 숫자판 위에 **첫 번째 숫자는 3입니다.**가 나타납니다. 플레이어가 입력한 숫자는 그대로 남습니다.

이 장에서는 3장의 프로젝트와 테스트 기기를 사용합니다. 무선 연결에는 PC와 기기가 함께 접속할 수 있는 외부 MQTT 브로커가 필요합니다. 브로커는 Desktop Manager가 보낸 명령과 기기가 보낸 상태를 중계합니다.

## 화면에서 Host 기능 사용하기

Host는 프로젝트를 열 때 `src/index.ts`의 `mount`에 `context`를 전달합니다. 이 객체를 Svelte 화면에도 넘기면 화면에서 운영자의 명령을 받을 수 있습니다.

1. `src/index.ts`를 여세요.
2. `props` 안의 `version: context.project.version,` 다음 줄에 `context,`를 추가하세요. 수정한 부분은 아래와 같습니다.

```ts
props: {
	name: context.project.name,
	version: context.project.version,
	context,
},
```

3. `src/App.svelte`의 `<script lang="ts">` 바로 아래에서 `let { name, version }`으로 시작하는 한 줄을 아래 코드로 교체하세요.

```ts
import { onMount } from "svelte";
import type { RemixAppContext } from "@remixapp/sdk";

let { name, version, context }: {
	name: string;
	version: string;
	context: RemixAppContext;
} = $props();
```

## 힌트 명령 등록하기

`press` 함수가 끝난 뒤 `</script>` 바로 앞에 아래 코드를 추가하세요.

```ts
let hint = $state("");

function resetRound() {
	digits = "";
	solved = false;
	message = "세 자리 번호를 입력하세요.";
	hint = "";
}

$effect(() => {
	context.manager.state.set({ solved, hintVisible: !solved && !!hint });
});

onMount(() => {
	const removeHint = context.manager.commands.register("hint", {
		label: "힌트 표시",
		handler() {
			if (solved) throw new Error("이미 풀린 보관함입니다.");
			hint = "첫 번째 숫자는 3입니다.";
		},
	});
	const removeStart = context.session.on("started", resetRound);
	const removeEnd = context.session.on("ended", resetRound);

	return () => {
		removeHint();
		removeStart();
		removeEnd();
	};
});
```

`hint`는 운영자가 보낼 수 있는 명령의 이름입니다. `$effect`는 정답을 맞혔는지와 힌트가 보이는지만 공유합니다. 플레이어가 입력한 숫자는 전송하지 않습니다.

Manager에서 한 팀의 플레이 시간을 **세션**이라고 합니다. 세션이 시작되거나 끝나면 `resetRound`가 이전 팀의 입력과 힌트를 지웁니다. 화면을 닫을 때는 `onMount`가 반환한 함수가 명령과 이벤트 등록을 해제합니다.

같은 파일의 `{#if !solved}`와 `<div class="keys">` 사이에 아래 코드를 넣으세요.

```svelte
{#if hint}
	<p aria-live="polite">{hint}</p>
{/if}
```

## 새 버전 배포하기

1. `remix.config.ts`에서 `version`을 `"0.1.1"`로 바꾸세요. 같은 보관함을 업데이트하므로 `projectId`는 그대로 두세요.
2. `locker` 폴더에서 아래 명령을 실행하세요.

```powershell
npm run typecheck
npm run build
```

3. 기기를 USB로 다시 연결하세요.
4. Desktop Manager에서 **ADB · 배포**를 열고 해당 기기의 **배포**를 누르세요.
5. `dist/locker-0.1.1.remixprj`를 선택하세요.

기기에 **locker · 0.1.1**과 숫자판이 보여야 합니다. 아직 힌트는 보이지 않습니다. USB는 등록이 끝날 때까지 연결해 두세요.

## Manager와 기기 연결하기

먼저 브로커 관리자에게 접속 주소, 사이트 ID, Manager용 계정과 기기 전용 계정을 받으세요. 직접 관리한다면 [브로커 권한 설정](../../guides/management.md#브로커-권한과-상태)을 확인하세요. 이 예제에는 게임용 MQTT 설정이 필요 없습니다.

1. PC와 기기의 자동 시각 설정을 켜세요. 두 장치의 시각 차이가 크면 명령이 만료될 수 있습니다.
2. 기기를 Wi-Fi에 연결하세요. 브로커 주소에는 양쪽에서 접속 가능한 호스트 이름을 사용하세요. 기기에서 `localhost`는 기기 자신을 가리킵니다.
3. Desktop Manager의 **설정**에서 **브로커 주소**, **사이트 ID**, **사용자 이름**, **비밀번호**를 입력하세요. 여기에는 Manager용 계정을 사용하세요.
4. **설정 저장**을 누른 뒤 **연결**을 누르세요.
5. **ADB · 배포**에서 방금 배포한 기기의 **기기 등록**을 누르세요.

기기 등록 창에서 아래 항목을 입력하세요. 예시 ID는 실제 브로커에서 허용한 값으로 바꾸세요.

| 항목 | 입력할 값 |
| --- | --- |
| **기기 ID** | 사이트 내에서 고유한 이름. 예를 들어 `locker-01` |
| **그룹 ID** | 같은 방에 속하는 기기를 묶을 이름. 예를 들어 `room-a` |
| **기기 이름** | 운영자가 알아볼 이름. 예를 들어 `보관함 7번` |
| **기기용 MQTT 사용자**, **기기용 MQTT 비밀번호** | 이 기기에 발급한 전용 계정 정보 |

**기기에 등록**을 누르세요. **기기 현황**에서 **보관함 7번**이 나타나고 **명령 가능**으로 바뀔 때까지 기다리세요. 등록 직후에는 Manager가 아직 기기 정보를 받는 중일 수 있습니다. USB를 뽑고 15초 뒤에도 **명령 가능**이면 무선으로 상태를 받고 있습니다.

## 첫 힌트 보내기

1. 기기에서 **3**을 누르세요. `3__`가 보입니다.
2. PC의 **기기 현황**에서 **보관함 7번**을 여세요.
3. **프로젝트 설정 · 명령** 탭의 **프로젝트 명령**에서 **힌트 표시 (hint)**를 선택하세요.
4. **실행**을 한 번 누르세요.
5. **명령 기록**에서 결과가 **성공**인지 확인하세요. 기기에 `3__`와 **첫 번째 숫자는 3입니다.**가 함께 보여야 합니다.
6. 기기에서 **1**, **4**를 누르세요. 힌트와 숫자판이 사라지고 다음 단서가 나타납니다.

<img src="locker-hint.png" width="280" alt="Android에서 입력한 숫자 3과 원격 힌트가 함께 보이는 화면">

명령이 목록에 없으면 기기에서 `0.1.1`이 실행 중인지 확인하세요. 응답이 늦거나 연결이 끊기면 [운영 중 문제 해결](../../guides/locker-operations.md#명령-결과가-불분명할-때)을 따르세요.

[회차별 운영 절차](../../guides/locker-operations.md)에 따라 다음 팀을 받을 준비를 해 보세요.
