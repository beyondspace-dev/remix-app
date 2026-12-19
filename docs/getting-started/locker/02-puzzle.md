# 2. 번호를 맞히면 단서가 나오는 보관함 만들기

플레이어가 숫자 버튼을 눌러 `314`를 입력하면 다음 단서를 보여 줍니다. 틀렸을 때는 처음부터 다시 입력할 수 있습니다.

## 예제 버튼을 숫자판으로 바꾸기

1. `src/App.svelte`를 여세요.
2. 파일 전체를 아래 코드로 교체하세요.
3. 파일을 저장하세요. 미리보기에 **보관함 7번**과 숫자 버튼이 나타납니다.

```svelte
<script lang="ts">
	import { context } from "@remixapp/sdk/context";

	const { name, version } = context.project;
	let digits = $state("");
	let solved = $state(false);
	let message = $state("세 자리 번호를 입력하세요.");

	function press(key: string) {
		digits += key;
		message = "";
		if (digits.length < 3) return;

		solved = digits === "314";
		message = solved ? "파란 서랍을 여세요." : "번호가 다릅니다. 다시 입력하세요.";
		digits = "";
	}
</script>

<main class="remix-template">
	<section>
		<small>{name} · {version}</small>
		<h1>보관함 7번</h1>
		<p aria-live="polite">{message || digits.padEnd(3, "_")}</p>
		{#if !solved}
			<div class="keys">
				{#each "1234567890" as key}
					<button onclick={() => press(key)}>{key}</button>
				{/each}
			</div>
		{/if}
	</section>
</main>

<style>
	section {
		width: min(84vw, 20rem);
		text-align: center;
	}
	.keys {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 0.5rem;
	}
	button {
		min-height: 3rem;
		font-size: 1.25rem;
	}
	button:last-child {
		grid-column: 2;
	}
</style>
```

`press`는 버튼을 누를 때마다 `digits`에 숫자를 하나씩 추가합니다. 세 자리까지 입력하면 `solved`가 숫자판을 계속 표시할지 결정합니다.

## 플레이어처럼 시험하기

![왼쪽의 보관함 숫자판과 오른쪽 remixApp dev 패널의 reset 버튼](locker-browser.png)

| 순서 | 할 일 | 화면에서 확인할 결과 |
| --- | --- | --- |
| 1 | **1**을 누릅니다. | `1__`가 표시됩니다. |
| 2 | **2**, **3**을 누릅니다. | **번호가 다릅니다. 다시 입력하세요.**가 나타납니다. |
| 3 | **3**, **1**, **4**를 누릅니다. | 숫자판이 사라지고 **파란 서랍을 여세요.**가 나타납니다. |
| 4 | 개발 패널에서 **reset**을 누릅니다. | 첫 안내 문구와 빈 숫자판이 나타납니다. |

## 문구를 직접 바꿔 보기

1. `press` 안에서 `파란 서랍을 여세요.`를 현장에 있는 물건을 가리키는 문장으로 바꾸세요.
2. 저장한 뒤 **reset**을 누르세요.
3. `314`를 입력하세요. 새 문구가 나오면 수정한 화면이 실행 중입니다.

다음 장에서도 정답은 `314`로 유지하세요. 개발 서버를 실행한 터미널에서 `Ctrl+C`를 눌러 종료하세요.

[다음 장에서 이 화면을 Android 기기에 설치합니다.](03-install.md)
