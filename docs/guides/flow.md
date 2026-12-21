# flow로 단계 관리

`context.flow()`는 프로젝트의 진행 단계를 이름이 붙은 상태로 정의합니다. 상태를 벗어나면 그 상태에서 시작한 소리, timer, 구독이 자동으로 정리됩니다. 선택 기능이므로 호출하지 않으면 아무 영향이 없습니다.

## 정의와 이동

```ts
import { context } from "@remixapp/sdk/context";

const story = context.flow("story", {
  standby: { label: "대기" },
  ranOut: {
    label: "배터리 부족",
    enter(scope) {
      scope.device.screen.setBrightness(0.05);
      scope.audio.play("audio/low-battery.wav", { loop: true });
    },
  },
  charging: { label: "충전 중" },
});

story.go("ranOut");
```

첫 번째 상태에서 시작합니다. 다른 상태에서 시작하려면 세 번째 인자에 `{ initial: "charging" }`을 전달합니다. `enter`는 선택이며 그 상태에 들어갈 때마다 실행됩니다. 시작 상태의 `enter`는 프로젝트의 `mount()`가 끝나 화면이 준비된 뒤 실행됩니다. 그 뒤에 정의한 flow는 정의한 코드가 끝난 직후 실행됩니다.

| 멤버 | 설명 |
| --- | --- |
| `current` | 현재 상태 이름입니다. |
| `entry` | 현재 상태의 이름, 인자, scope를 담은 `{ state, args, scope }`입니다. |
| `expect(state)` | 그 상태의 `entry`를 반환합니다. 다른 상태이면 예외가 발생합니다. |
| `go(state, options?)` | 지정한 상태로 이동합니다. 중간 상태의 `enter`는 실행하지 않습니다. |
| `next(options?)` | 정의한 순서에서 다음 상태로 이동합니다. 마지막 상태이면 이동하지 않습니다. |
| `subscribe(listener)` | 현재 상태로 바로 한 번, 이후 바뀔 때마다 호출합니다. 구독을 끊는 함수를 반환합니다. |
| `is(order, state)` | 현재 상태의 순서를 다른 상태와 비교합니다. [순서 비교](#순서-비교)를 참고하세요. |
| `has(name)` | 문자열이 이 flow의 상태 이름인지 확인합니다. |
| `name`, `states` | flow 이름과 상태 이름 목록입니다. |

`go()`와 `next()`는 이동했으면 `true`, 이동하지 않았으면 `false`를 반환합니다. 이미 그 상태이거나 프로젝트가 종료되었으면 이동하지 않습니다. 단, [인자](#인자-전달)를 넣으면 이미 그 상태여도 다시 들어갑니다. 없는 상태 이름은 TypeScript 오류가 되고, 실행 중에는 예외가 발생합니다.

`from`을 지정하면 그 상태일 때만 이동합니다. 시간이 걸린 작업이 끝났을 때 이미 다른 단계로 넘어간 경우를 막습니다.

```ts
story.go("charging", { from: "ranOut" });
story.next({ from: ["standby", "ranOut"] });
```

flow 이름에는 영문, 숫자, `.`, `_`, `-`를 64자까지 쓸 수 있습니다. 상태 이름에는 제한이 없지만 `1`, `2`처럼 정수로만 쓰면 JavaScript가 작은 수부터 맨 앞에 놓으므로 정의한 순서와 달라질 수 있습니다. 이때 콘솔에 경고가 표시되니 `step1`처럼 바꾸세요.

## 순서 비교

여러 단계에 걸친 조건은 `is()`로 확인합니다. 상태를 정의한 순서에서 현재 상태가 어디에 있는지 비교합니다.

```ts
story.is(">=", "charging"); // charging이거나 그 뒤
story.is(">", "charging"); // charging 뒤
story.is("<", "charging"); // charging 전
story.is("<=", "charging"); // charging이거나 그 전
```

같은 상태인지는 `story.current === "charging"`으로 확인합니다. `is()`는 현재 위치만 비교하므로 그 상태를 실제로 거쳤는지는 알 수 없습니다. 앞 단계로 되돌아가면 결과도 바뀝니다.

## 인자 전달

앱을 열 때 대화방을 지정하는 것처럼 상태에 값을 넘기려면 `enter`의 두 번째 인자에 타입을 적습니다.

```ts
const app = context.flow("app", {
  home: {},
  messages: {
    enter(scope, args: { threadId: string }) {
      scope.audio.play(`audio/${args.threadId}.mp3`);
    },
  },
});

app.go("messages", { args: { threadId: "mom" } });
```

`args`를 빠뜨리거나 타입이 다르면 TypeScript 오류가 됩니다. `enter`에서 할 일이 없어도 인자를 받는 상태라면 `enter(_scope, _args: { threadId: string }) {}`처럼 적습니다.

이미 그 상태일 때 `args`를 넣어 `go()`를 호출하면 이전 scope를 정리하고 새 인자로 다시 들어갑니다. `args` 없이 호출하면 이동하지 않습니다.

운영자 버튼, `remix.flow.go` 명령, `next()`, `initial`은 인자를 넘길 수 없습니다. 이때 사용할 값을 `preset`에 적습니다.

```ts
messages: {
  preset: { threadId: "mom" },
  enter(scope, args: { threadId: string }) {},
},
```

`preset`이 없으면 운영자 버튼이 비활성화되고, 나머지는 예외가 발생합니다.

### 현재 인자와 scope 읽기

`entry`는 `enter` 밖에서도 현재 상태의 인자와 scope를 읽게 해 줍니다. `entry.scope`는 `enter`가 받는 scope와 같으므로 어디서 쓰든 상태를 벗어날 때 함께 정리됩니다.

```ts
const { args, scope } = app.expect("messages");
scope.audio.play(`audio/${args.threadId}-reply.mp3`);
```

`entry`는 상태에 들어갈 때마다 새로 만들어지고 이후에는 바뀌지 않습니다. 시작 상태의 `entry`는 flow를 정의한 직후부터 쓸 수 있습니다.

## 여러 flow

한 flow는 한 번에 하나의 상태만 가집니다. 동시에 진행되는 일은 flow를 나눕니다.

```ts
const call = context.flow("call", {
  idle: {},
  ringing: {
    enter(scope) {
      scope.audio.play("audio/ring.mp3", { loop: true });
      scope.lifecycle.setTimeout(() => call.go("idle"), 20_000);
    },
  },
});
```

한 flow를 옮겨도 다른 flow는 그대로입니다. 함께 바뀌어야 하면 `enter`에서 직접 옮깁니다.

```ts
charging: {
  enter() {
    call.go("idle");
  },
},
```

여러 상태가 같은 기기 기능을 쓰면 다음과 같이 동작합니다.

| 기능 | 동시에 사용할 때 |
| --- | --- |
| 소리 | 겹쳐서 재생되고, 각 상태는 자신이 재생한 소리만 멈춥니다. |
| `keepAwake()` | 요청이 하나라도 남아 있으면 화면을 켜 둡니다. |
| 밝기 | 마지막 요청을 적용합니다. 그 상태가 끝나면 남아 있는 요청의 밝기로, 없으면 원래 밝기로 돌아갑니다. |
| 진동 | 마지막 요청이 울립니다. 먼저 울린 상태가 끝나도 새 진동은 멈추지 않습니다. |

상태가 진행되는 동안 `context.device.screen.setBrightness()`를 호출하면 그 값이 바로 적용되고, 상태가 끝난 뒤에도 유지됩니다.

## scope

`enter`가 받는 `scope`는 `context`와 같은 모양이지만 그 상태에서만 유효합니다. `scope.flow`만 없습니다.

상태를 벗어날 때 자동으로 정리되는 것:

- `scope.audio`로 재생한 소리
- `scope.lifecycle`의 timer와 `signal`을 전달한 작업
- `scope.events.on()`, `scope.session.on()` 구독
- `scope.manager.commands.register()`로 등록한 명령
- `scope.device`의 `screen.keepAwake()`, `screen.setBrightness()`, `vibration`, `camera.attach()`

화면 방향, 볼륨, Host panel처럼 되돌릴 대상이 없는 설정은 마지막 값을 유지합니다. `scope.audio.preload()`와 `scope.images.preload()`로 준비한 파일은 프로젝트 전체가 함께 쓰므로 상태가 끝나도 해제되지 않습니다.

> **주의:** `enter` 안에서 `scope` 대신 `context`를 쓰면 상태가 끝나도 정리되지 않습니다. 여러 단계에 걸쳐 나오는 배경 음악은 `context.audio`로, 그 단계에서만 필요한 것은 `scope`로 실행하세요.

브라우저의 `setTimeout()`과 `addEventListener()`는 scope가 알 수 없습니다. `scope.lifecycle.setTimeout()`을 쓰거나 signal을 전달합니다.

```ts
enter(scope) {
  window.addEventListener("pointerdown", onTouch, {
    signal: scope.lifecycle.signal,
  });
}
```

`enter`는 `async`로 작성할 수 있습니다. `await`하는 동안 상태를 벗어나면 이후의 `scope` 비동기 호출이 `AbortError`로 reject되어 이전 단계의 흐름이 이어지지 않습니다. 소리의 `ended`도 resolve되지 않습니다.

```ts
async enter(scope) {
  const voice = await scope.audio.play("audio/voice.wav");
  await voice.ended;
  story.next({ from: "intro" });
}
```

`enter`가 실패하면 console에 오류를 남기고 그 상태를 유지합니다.

## 운영자 화면

정의한 flow는 Host panel과 Desktop Manager의 기기 상세 화면에 상태별 버튼으로 나타납니다. 운영자는 현재 상태를 보고 원하는 단계로 바로 옮길 수 있습니다. `context.host.panel`로 만든 프로젝트 버튼과는 별도 영역입니다.

```ts
context.flow("story", states, { label: "본편" });
context.flow("animation", states, { operator: false });
```

`label`은 화면에 보일 이름이고, `operator: false`로 정의한 flow는 두 화면에 모두 나타나지 않습니다.

Desktop Manager의 **명령 전송**에서는 `remix.flow.go` 명령으로 여러 기기를 함께 옮길 수 있습니다. `flow`와 `state`에는 표시 이름이 아니라 코드에 쓴 이름을 입력합니다.

## MQTT로 이동

```ts
context.events.on("mqtt:message", ({ topic, payload }) => {
  const state = new TextDecoder().decode(payload);
  if (topic === "room/story" && story.has(state)) story.go(state);
});
```

## Svelte 5

`@remixapp/sdk/svelte`의 `reactive()`로 감싸면 `current`가 반응형 값이 됩니다. Svelte 5.7 이상이 필요합니다.

```ts
// src/flows.ts
import { context } from "@remixapp/sdk/context";
import { reactive } from "@remixapp/sdk/svelte";

export const story = reactive(
  context.flow("story", { standby: {}, ranOut: {}, charging: {} }),
);
```

```svelte
<script lang="ts">
  import { story } from "./flows";

  const isOff = $derived(story.current === "ranOut");
</script>

{#if isOff}
  <p>배터리가 부족합니다.</p>
{/if}
<button onclick={() => story.next()}>다음</button>
```

flow는 component 안이 아니라 이처럼 별도 module에서 한 번만 정의하세요. 같은 이름으로 다시 정의하면 이전 flow를 끝내고 처음 상태부터 시작합니다.

`entry`, `expect()`, `is()`도 반응형입니다. [인자를 받는 상태](#인자-전달)는 `entry`를 key로 써서 표시합니다. 그러면 같은 앱을 다른 인자로 열 때도 component가 새로 만들어집니다.

```svelte
{#key app.entry}
  {#if app.entry.state === "messages"}
    <Messages />
  {/if}
{/key}
```

앱 안의 component는 깊이와 상관없이 `expect()`로 같은 인자와 scope를 받습니다.

```svelte
<script lang="ts">
  import { app } from "./flows";

  const { args, scope } = app.expect("messages");
</script>

<h1>{args.threadId}</h1>
```

이처럼 `<script>`에서 한 번 꺼내 두면 사라지는 animation이 재생되는 동안에도 `args`가 바뀌지 않습니다. `scope`는 animation을 기다리지 않고 상태를 벗어날 때 바로 끝납니다. `{#key}`로 감싼 화면 전체에 animation을 적용하려면 `out:fade|global`처럼 `|global`을 붙입니다.

감싸지 않은 flow도 Svelte store 규칙을 따르므로 `$story`나 `fromStore(story)`로 읽을 수 있습니다.

단계가 아니라 component가 화면에 있는 동안만 필요한 작업은 [Svelte component의 scope](svelte-scope.md)로 정리합니다.

## reset

프로젝트를 reset하면 모든 flow가 끝나고 처음 상태부터 다시 시작합니다. 앱이 다시 켜진 뒤 이어서 진행해야 하면 상태를 직접 저장합니다.

```ts
const states = { intro: {}, puzzle: {}, ending: {} };
const saved = context.storage.project.get<string>("story");
const story = context.flow("story", states, {
  initial: saved && saved in states ? (saved as keyof typeof states) : "intro",
});
story.subscribe((state) => context.storage.project.set("story", state));
```

저장한 값은 reset 뒤에도 남습니다. 새 회차를 처음부터 시작하려면 `context.storage.project.remove("story")`를 먼저 호출한 뒤 reset합니다.

## 관련 문서

- [RemixAppContext](../reference/context.md)
- [Svelte component의 scope](svelte-scope.md)
- [프로젝트 lifecycle](../concepts/lifecycle.md)
- [Host panel](host-panel.md)
- [Desktop Manager와 현장 운영](management.md)
