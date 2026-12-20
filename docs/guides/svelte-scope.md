# Svelte component의 scope

`componentScope()`는 Svelte component가 화면에 있는 동안만 유효한 context를 만듭니다. component가 사라지면 이 context로 시작한 소리, timer, 구독이 자동으로 정리됩니다. Svelte 5.7 이상이 필요합니다.

```svelte
<script lang="ts">
  import { componentScope } from "@remixapp/sdk/svelte";

  const scope = componentScope();
  let late = $state(false);

  scope.audio.play("audio/ring.mp3", { loop: true });
  scope.lifecycle.setTimeout(() => (late = true), 5000);
</script>

<p>{late ? "부재중 전화" : "전화가 왔습니다."}</p>
```

`scope`는 `context`와 같은 모양이며 `flow`만 없습니다. 정리되는 것과 마지막 값을 유지하는 것은 [flow의 scope](flow.md#scope)와 같습니다. flow와 component가 함께 밝기나 진동을 쓸 때의 우선순위도 [여러 flow](flow.md#여러-flow)의 규칙을 따릅니다.

## 언제 무엇을 쓰나

| 필요한 기간 | 사용할 것 |
| --- | --- |
| 프로젝트가 끝날 때까지 | `context` |
| 진행 단계가 바뀔 때까지 | [flow](flow.md)의 `enter(scope)` |
| component가 화면에 있는 동안 | `componentScope()` |

여러 component가 한 상태의 scope를 함께 쓰려면 [flow의 `expect()`](flow.md#현재-인자와-scope-읽기)로 읽습니다.

## 호출 위치

`onMount()`처럼 component의 `<script>`에서 바로 호출합니다. click handler나 timer 안에서 호출하면 오류가 발생합니다. 미리 만들어 둔 `scope`는 어디서든 쓸 수 있습니다.

```svelte
<script lang="ts">
  const scope = componentScope();

  async function hint() {
    await scope.audio.play("audio/hint.wav");
  }
</script>

<button onclick={hint}>힌트</button>
```

호출한 component마다 별도의 scope가 생깁니다. 자식 component는 직접 `componentScope()`를 호출하거나 부모의 `scope`를 prop으로 받습니다. 여러 component가 함께 쓰는 함수에서 호출해도 그 함수를 부른 component에 연결됩니다.

## component가 사라질 때

- 사라지는 animation이 있으면 animation이 끝난 뒤 정리합니다. 화면이 꺼져 있으면 animation이 멈추므로 화면이 다시 켜진 뒤 정리합니다.
- `await`하는 동안 component가 사라지면 이후의 `scope` 비동기 호출은 `AbortError`로 reject됩니다.
- `onDestroy()`에서는 `scope`가 이미 끝났을 수 있습니다. 마지막으로 보낼 것이 있으면 `context`를 사용하세요.
- 브라우저의 `setTimeout()`과 `addEventListener()`는 정리하지 않습니다. `scope.lifecycle.setTimeout()`을 쓰거나 `scope.lifecycle.signal`을 전달하세요.

## 같은 이름의 Manager 명령

Svelte는 새 component를 만든 뒤 이전 component를 없앱니다. 그래서 두 component가 `scope.manager.commands.register()`로 같은 이름을 등록하면 오류 없이 나중에 등록한 명령으로 바뀝니다. 같은 component를 동시에 여러 개 표시하면 마지막 하나만 명령을 받으므로, 이때는 부모에서 한 번만 등록하세요.

`context`나 flow에서 이미 등록한 이름은 바꿀 수 없고 오류가 발생합니다.

## 관련 문서

- [flow로 단계 관리](flow.md)
- [RemixAppContext](../reference/context.md)
- [프로젝트 lifecycle](../concepts/lifecycle.md)
