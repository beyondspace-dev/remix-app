import { DEV_STYLES } from "./styles.js";

const DEV_HTML = `
  <div class="shell">
    <header class="mast remix-dev-panel">
      <h1 data-dev-project></h1>
      <p data-remix-dev-status role="status">시작 중</p>
      <div class="views">
        <button type="button" class="small" data-toggle-panel="device" aria-controls="dev-device">기기 조작</button>
        <button type="button" class="small" data-toggle-panel="project" aria-controls="dev-project">프로젝트·로그</button>
      </div>
      <button type="button" class="small primary" data-remix-reset>초기화</button>
    </header>

    <aside id="dev-device" class="side device remix-dev-panel" aria-label="기기 조작">
      <p class="hint" data-device-hint hidden>프로젝트가 실행되면 기기를 조작할 수 있습니다.</p>
      <fieldset data-device-controls disabled aria-label="시뮬레이터">
        <section>
          <h2>버튼</h2>
          <div class="buttons">
            <button type="button" data-remix-key="BACK">뒤로</button>
            <button type="button" data-remix-key="VOLUME_UP">볼륨 +</button>
            <button type="button" data-remix-key="VOLUME_DOWN">볼륨 −</button>
          </div>
        </section>
        <section>
          <h2>화면</h2>
          <div class="toggle" role="group" aria-label="화면">
            <button type="button" data-screen-power="on">켬</button>
            <button type="button" data-screen-power="off">끔</button>
          </div>
          <div class="split">
            <label class="check"><input data-screen-timeout type="checkbox">자동 화면 꺼짐</label>
            <span class="hint" data-screen-timeout-text></span>
          </div>
        </section>
        <section>
          <h2>배터리와 네트워크</h2>
          <label class="field">
            <span class="split">배터리 <output data-battery-text></output></span>
            <input data-battery type="range" aria-label="배터리" min="0" max="100" value="100">
          </label>
          <div class="checks">
            <label class="check"><input data-charge type="checkbox" checked>충전 중</label>
            <label class="check"><input data-online type="checkbox" checked>네트워크 연결</label>
          </div>
        </section>
        <section>
          <h2>MQTT 수신</h2>
          <label class="field">연결<select data-connection></select></label>
          <label class="field">토픽<input data-topic value="demo/test" spellcheck="false"></label>
          <label class="field">내용<textarea data-payload rows="2" spellcheck="false">hello</textarea></label>
          <button type="button" data-inject>메시지 받기</button>
          <details>
            <summary>외부 브로커 연결</summary>
            <label class="field">WebSocket 주소<input data-url type="url" placeholder="wss://broker/mqtt" spellcheck="false"></label>
            <button type="button" data-connect>연결</button>
          </details>
        </section>
        <section>
          <h2>입력 기록</h2>
          <div class="buttons">
            <button type="button" data-record>기록 시작</button>
            <button type="button" data-replay disabled>재생</button>
          </div>
        </section>
      </fieldset>
    </aside>

    <section class="preview" aria-label="프로젝트 화면">
      <div class="bar remix-dev-panel">
        <select data-view-preset aria-label="화면 크기">
          <option value="360x640">작은 휴대폰 360 × 640</option>
          <option value="360x800">휴대폰 360 × 800</option>
          <option value="412x915">큰 휴대폰 412 × 915</option>
          <option value="600x960">작은 태블릿 600 × 960</option>
          <option value="800x1280">태블릿 800 × 1280</option>
          <option value="custom">직접 입력</option>
          <option value="fill">남은 영역 전체</option>
        </select>
        <span class="size">
          <input data-view-width type="number" min="200" max="4000" aria-label="너비">
          <span aria-hidden="true">×</span>
          <input data-view-height type="number" min="200" max="4000" aria-label="높이">
        </span>
        <button type="button" data-view-rotate aria-pressed="false">가로</button>
        <select data-view-zoom aria-label="배율">
          <option value="fit">맞춤</option>
          <option value="0.5">50%</option>
          <option value="0.75">75%</option>
          <option value="1">100%</option>
          <option value="1.5">150%</option>
        </select>
        <label class="check"><input data-touch type="checkbox">터치 입력</label>
        <span class="hint" data-touch-hint>터치 입력은 <code>dev --open</code>으로 연 창에서 켤 수 있습니다.</span>
      </div>
      <div class="notice" hidden>
        <span role="status" data-dev-failure></span>
        <button type="button" data-edit-constants hidden>상수 입력</button>
      </div>
      <div class="stage" data-view-stage>
        <div class="bezel">
          <div class="box" data-view-box>
            <main class="remix-dev-device" data-view-device aria-label="프로젝트 미리보기">
              <div id="remix-project-root"></div>
            </main>
          </div>
        </div>
      </div>
      <div class="vibration remix-dev-panel">
        <div class="vibration-level">
          <span>진동</span>
          <div class="meter" data-vibration role="meter" aria-label="진동 세기" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
            <div data-vibration-level></div>
            <i data-vibration-peak hidden></i>
          </div>
          <span data-vibration-text></span>
          <label class="check"><input data-vibration-sound type="checkbox">소리</label>
          <button type="button" class="small" data-vibration-edit aria-controls="dev-vibration-editor">편집기</button>
        </div>
        <form id="dev-vibration-editor" data-vibration-editor aria-label="진동 패턴 편집기" hidden>
          <label class="field">패턴 (1~f 세기, _ 멈춤)<input data-vibration-pattern value="fff_ fff__ 999" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
          <label class="field">한 글자 (ms)<input data-vibration-frame type="number" min="1" value="50" required></label>
          <label class="check"><input data-vibration-repeat type="checkbox">반복</label>
          <button data-vibration-play>재생</button>
          <button type="button" data-vibration-copy>복사</button>
        </form>
      </div>
    </section>

    <aside id="dev-project" class="side project remix-dev-panel" aria-label="프로젝트와 로그">
      <div class="scroll">
        <section class="state">
          <h2>프로젝트</h2>
          <p class="none">프로젝트가 표시한 단계, 상태, 버튼이 여기에 나타납니다.</p>
          <div class="flows" data-remix-project-flows hidden></div>
          <dl data-remix-project-panel-status></dl>
          <div class="buttons" data-remix-project-panel-buttons></div>
        </section>
        <section data-dev-constants hidden>
          <h2>상수</h2>
        </section>
      </div>
      <section class="log">
        <div class="split">
          <h2>로그</h2>
          <button type="button" class="small ghost" data-log-clear>지우기</button>
        </div>
        <ol data-log tabindex="0" aria-label="로그"></ol>
      </section>
    </aside>
  </div>
`;

const PANELS_KEY = "remix:dev:panels";

export function createDevHost(projectName: string): HTMLElement {
  document.documentElement.lang = "ko";
  document.documentElement.dataset.remixDev = "true";
  document.title = `${projectName} 개발 서버`;
  document.body.innerHTML = DEV_HTML;

  const style = document.createElement("style");
  style.textContent = DEV_STYLES;
  document.head.append(style);

  document.querySelector<HTMLElement>("[data-dev-project]")!.textContent =
    projectName;
  installPanelToggles();
  document.querySelector("[data-battery-text]")!.textContent =
    document.querySelector<HTMLInputElement>("[data-battery]")!.value + "%";

  const projectRoot = document.querySelector<HTMLElement>(
    "#remix-project-root",
  );

  if (!projectRoot) {
    throw new Error("Failed to create remixApp dev root");
  }

  return projectRoot;
}

/**
 * Shows the run state of the project, and the reason when it cannot run. The
 * controls keep their state during a reset, so they do not lose the focus.
 */
export function renderRunState(
  state: "실행 대기" | "마운트 중" | "실행 중" | "마운트 실패" | "중지됨",
  message?: string,
): void {
  const waiting = state === "실행 대기";
  const failed = state === "마운트 실패";
  const running = state === "실행 중";
  if (waiting || failed || running) {
    document.querySelector<HTMLFieldSetElement>(
      "[data-device-controls]",
    )!.disabled = !running;
    document.querySelector<HTMLElement>("[data-device-hint]")!.hidden = running;
  }
  const reset =
    document.querySelector<HTMLButtonElement>("[data-remix-reset]")!;
  reset.disabled = waiting;
  reset.textContent = failed ? "다시 시도" : "초기화";
  document.querySelector<HTMLElement>("[data-edit-constants]")!.hidden =
    !waiting;
  const status = document.querySelector<HTMLElement>("[data-remix-dev-status]");
  const notice = document.querySelector<HTMLElement>("[data-dev-failure]");
  if (status) {
    status.textContent = state;
    status.classList.toggle("bad", failed);
  }
  if (notice) {
    notice.textContent = message ?? "";
    notice.parentElement!.hidden = message === undefined;
    notice.parentElement!.classList.toggle("bad", failed);
  }
}

export function clearDevHostPanel(): void {
  document
    .querySelector<HTMLElement>("[data-remix-project-panel-status]")
    ?.replaceChildren();
  document
    .querySelector<HTMLElement>("[data-remix-project-panel-buttons]")
    ?.replaceChildren();
}

/**
 * Wide windows hide each panel on its own and remember the choice. Windows
 * without room beside the project open one panel over the preview instead.
 */
function installPanelToggles(): void {
  const shell = document.querySelector<HTMLElement>(".shell")!;
  const narrow = matchMedia("(max-width: 719px)");
  const hidden = new Set<string>(
    JSON.parse(localStorage.getItem(PANELS_KEY) ?? "[]"),
  );
  let opened = "";
  const buttons = document.querySelectorAll<HTMLButtonElement>(
    "[data-toggle-panel]",
  );

  const preview = document.querySelector<HTMLElement>(".preview")!;
  const device = document.querySelector<HTMLElement>("#dev-device")!;
  const toolbar = document.querySelector<HTMLElement>(".bar")!;
  const render = () => {
    const parent = narrow.matches ? device : preview;
    if (toolbar.parentElement !== parent) parent.prepend(toolbar);
    preview.inert = narrow.matches && !!opened;
    for (const button of buttons) {
      const name = button.dataset.togglePanel!;
      const shown = narrow.matches ? opened === name : !hidden.has(name);
      button.setAttribute("aria-expanded", String(shown));
      shell.classList.toggle(`no-${name}`, !shown);
    }
  };
  for (const button of buttons) {
    button.onclick = () => {
      const name = button.dataset.togglePanel!;
      if (narrow.matches) {
        opened = opened === name ? "" : name;
      } else {
        if (!hidden.delete(name)) hidden.add(name);
        localStorage.setItem(PANELS_KEY, JSON.stringify([...hidden]));
      }
      render();
    };
  }
  document.querySelector<HTMLButtonElement>("[data-edit-constants]")!.onclick =
    () => {
      if (narrow.matches) opened = "project";
      else hidden.delete("project");
      render();
      document
        .querySelector<HTMLInputElement>("[data-dev-constants] input:invalid")
        ?.focus();
    };
  narrow.addEventListener("change", render);
  render();
}
