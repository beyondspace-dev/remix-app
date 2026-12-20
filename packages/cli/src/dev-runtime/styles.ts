/** Follows the tokens and controls of the Desktop Manager. */
export const DEV_STYLES = `
:root {
  --bg: #1a1816;
  --panel: #211f1d;
  --panel-2: #302e2b;
  --text: #f6f1ed;
  --sub: #bab5ad;
  --accent: #fff890;
  --line: #47443f;
  --rule: #99958f;
  --control: #65615b;
  --bad: #ffa598;
  --radius: 6px;
  color-scheme: dark;
  background: var(--bg);
  color: var(--text);
  font: 14px/1.45 "Pretendard Variable", Pretendard, "Malgun Gothic", sans-serif;
  letter-spacing: -0.012em;
  scrollbar-color: #605c55 transparent;
  scrollbar-width: thin;
}

* {
  box-sizing: border-box;
}

[hidden] {
  display: none !important;
}

body,
h1,
h2,
p,
dl,
dd,
ol {
  margin: 0;
}

body {
  height: 100dvh;
  overflow: hidden;
}

h1 {
  font-size: 17px;
  font-weight: 625;
  letter-spacing: -0.025em;
  overflow-wrap: anywhere;
}

h2 {
  font-size: 13px;
  font-weight: 600;
  color: var(--sub);
}

code,
textarea,
[data-topic],
[data-url],
[data-vibration-pattern],
[data-log] {
  font-family: Consolas, "Pretendard Variable", "Malgun Gothic", monospace;
  font-size: 13px;
  letter-spacing: 0;
}

button,
input,
select,
textarea {
  font: inherit;
  letter-spacing: inherit;
  color: var(--text);
  border: 1px solid var(--control);
  border-radius: var(--radius);
  min-width: 0;
  min-height: 36px;
  padding: 6px 12px;
  background: transparent;
}

button {
  cursor: pointer;
  font-weight: 530;
}

button:hover:not(:disabled) {
  background: var(--panel-2);
  border-color: var(--rule);
}

:is(button, input, select, textarea):disabled {
  opacity: 0.48;
  cursor: not-allowed;
}

button.small {
  min-height: 32px;
  padding: 4px 12px;
}

button.ghost {
  border-color: transparent;
}

button.primary,
button[aria-pressed="true"] {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--bg);
  font-weight: 650;
}

button.primary:disabled {
  background: transparent;
  border-color: var(--control);
  color: var(--text);
}

:is(button.primary, button[aria-pressed="true"]):hover:not(:disabled) {
  background: #fffbc8;
}

input,
select,
textarea {
  background: var(--panel);
  accent-color: var(--accent);
}

textarea {
  display: block;
  width: 100%;
  resize: vertical;
}

option {
  background: var(--panel);
  color: var(--text);
}

input[type="checkbox"] {
  width: 16px;
  height: 16px;
  min-height: 0;
  margin: 0;
  flex: none;
}

input[type="range"] {
  width: 100%;
  min-height: 24px;
  padding: 0;
}

:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

select,
summary,
.check {
  cursor: pointer;
}

.field {
  display: grid;
  gap: 4px;
  font-size: 13px;
  color: var(--sub);
}

.check {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 36px;
  white-space: nowrap;
}

.check:has(:disabled) {
  color: var(--sub);
  cursor: not-allowed;
}

.checks,
.buttons {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.checks {
  column-gap: 20px;
}

.toggle {
  display: flex;
}

.toggle button {
  flex: 1;
}

.toggle button:first-child {
  border-radius: var(--radius) 0 0 var(--radius);
}

.toggle button:last-child {
  border-left: 0;
  border-radius: 0 var(--radius) var(--radius) 0;
}

.split {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.hint {
  font-size: 13px;
  color: var(--sub);
  word-break: keep-all;
}

[data-device-controls] {
  margin: 0;
  padding: 0;
  border: 0;
  min-width: 0;
}

[data-device-hint] {
  padding: 16px;
  border-bottom: 1px solid var(--line);
}

.notice {
  margin: 0 16px;
  padding: 10px 14px;
  border-left: 2px solid currentColor;
  background: var(--panel-2);
  color: var(--accent);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  overflow-wrap: anywhere;
  max-height: 120px;
  overflow: auto;
}

.shell {
  height: 100%;
  display: grid;
  grid-template:
    "mast mast mast" auto
    "device preview project" minmax(0, 1fr)
    / clamp(248px, 18vw, 320px) minmax(0, 1fr) clamp(288px, 26vw, 480px);
}

.shell.no-device {
  grid-template-columns: 0 minmax(0, 1fr) clamp(288px, 26vw, 480px);
}

.shell.no-project {
  grid-template-columns: clamp(248px, 18vw, 320px) minmax(0, 1fr) 0;
}

.shell.no-device.no-project {
  grid-template-columns: 0 minmax(0, 1fr) 0;
}

.no-device .device,
.no-project .project {
  display: none;
}

.mast {
  grid-area: mast;
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 52px;
  max-height: 40dvh;
  overflow: auto;
  padding: 8px 16px;
  border-bottom: 1px solid var(--line);
}

.mast p {
  flex: 1;
  color: var(--sub);
}

.notice.bad,
.mast p.bad {
  color: var(--bad);
}

.views {
  display: flex;
  gap: 8px;
}

.views button[aria-expanded="true"] {
  background: var(--panel-2);
  border-color: var(--rule);
}

.side section {
  padding: 16px;
  display: grid;
  gap: 12px;
  align-content: start;
}

.side section + section,
.side .scroll + section {
  border-top: 1px solid var(--line);
}

.device {
  grid-area: device;
  overflow: auto;
  border-right: 1px solid var(--line);
}

.device details[open] {
  display: grid;
  gap: 12px;
}

.device details[open] > * + * {
  margin-top: 12px;
}

.device summary {
  padding: 4px 0;
  color: var(--sub);
}

.preview {
  grid-area: preview;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 12px 16px;
}

.size {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--sub);
}

.size input {
  width: 72px;
  padding-inline: 8px;
  text-align: center;
  font-variant-numeric: tabular-nums;
  appearance: textfield;
}

.size input::-webkit-inner-spin-button {
  display: none;
}

.bar .check {
  margin-left: 8px;
}

.stage {
  flex: 1;
  min-height: 0;
  margin: 4px 16px 16px;
  display: flex;
  overflow: hidden;
}

.bezel {
  margin: auto;
  flex: none;
  padding: 6px;
  border: 2px solid #87817b;
  border-radius: 12px;
}

.fill .bezel {
  padding: 0;
  border: 0;
  border-radius: 0;
}

.box {
  overflow: hidden;
}

.vibration {
  display: grid;
  gap: 8px;
  padding: 0 16px 12px;
  font-size: 13px;
  color: var(--sub);
}

.vibration-level {
  display: grid;
  grid-template-columns: auto minmax(0, 240px) 80px auto auto;
  align-items: center;
  justify-content: center;
  gap: 12px;
}

[data-vibration-edit][aria-expanded="true"] {
  background: var(--panel-2);
  border-color: var(--rule);
}

[data-vibration-editor] {
  display: flex;
  flex-wrap: wrap;
  align-items: end;
  justify-content: center;
  gap: 8px;
}

[data-vibration-editor] .field:has([data-vibration-pattern]) {
  flex: 1 1 200px;
  max-width: 360px;
}

[data-vibration-frame] {
  width: 88px;
}

[data-vibration-play] {
  min-width: 60px;
}

.meter {
  position: relative;
  height: 8px;
  border-radius: 2px;
  background: var(--panel-2);
}

.meter [data-vibration-level] {
  height: 100%;
  width: 0;
  border-radius: inherit;
  background: var(--accent);
}

.meter [data-vibration-peak] {
  position: absolute;
  top: -3px;
  bottom: -3px;
  width: 2px;
  margin-left: -2px;
  background: var(--text);
}

[data-vibration-text] {
  font-variant-numeric: tabular-nums;
}

.remix-dev-device {
  transform-origin: 0 0;
  background: #000;
}

.remix-dev-device[inert] {
  filter: brightness(0.6);
}

#remix-project-root {
  width: 100%;
  height: 100%;
}

.project {
  grid-area: project;
  display: flex;
  flex-direction: column;
  border-left: 1px solid var(--line);
}

.scroll {
  flex: 0 1 auto;
  max-height: 64%;
  overflow: auto;
}

.state:has(button, dt) .none {
  display: none;
}

.none {
  color: var(--sub);
}

.flows,
.flows > div {
  display: grid;
  gap: 8px;
}

.flows {
  gap: 16px;
}

.flows button[aria-pressed="true"]:disabled {
  opacity: 1;
}

.flows strong {
  font-weight: 600;
}

dl {
  display: grid;
  grid-template-columns: fit-content(40%) minmax(0, 1fr);
  gap: 8px 16px;
}

dl:empty,
.buttons:empty {
  display: none;
}

dt {
  color: var(--sub);
}

dt,
dd {
  overflow-wrap: anywhere;
}

[data-dev-constants] form {
  display: grid;
  gap: 12px;
  justify-items: start;
}

[data-dev-constants] .field {
  width: 100%;
}

[data-dev-constants] label:has(:required) {
  color: var(--text);
}

.project .log {
  flex: 1;
  min-height: min(120px, 45%);
  padding-bottom: 0;
  grid-template-rows: auto minmax(0, 1fr);
  align-content: stretch;
}

[data-log] {
  margin: 0 -16px;
  padding: 0 16px 16px;
  list-style: none;
  overflow: auto;
}

[data-log]:empty::before {
  content: "기록된 이벤트가 없습니다.";
  color: var(--sub);
}

[data-log]:focus-visible {
  outline-offset: -2px;
}

[data-log] li {
  padding: 4px 0;
  overflow-wrap: anywhere;
}

[data-log] time {
  color: var(--sub);
  margin-right: 8px;
}

[data-log] b {
  font-weight: 600;
  margin-right: 8px;
}

[data-log] span {
  color: var(--sub);
}

[data-log] .bad b {
  color: var(--bad);
}

@media (max-width: 1099px) {
  .shell,
  .shell.no-device,
  .shell.no-project {
    grid-template:
      "mast mast" auto
      "preview device" minmax(0, 1fr)
      "preview project" minmax(0, 1fr)
      / minmax(0, 1fr) clamp(256px, 34vw, 336px);
  }

  .shell.no-device {
    grid-template-rows: auto 0 minmax(0, 1fr);
  }

  .shell.no-project {
    grid-template-rows: auto minmax(0, 1fr) 0;
  }

  .shell.no-device.no-project {
    grid-template-columns: minmax(0, 1fr) 0;
  }

  .device {
    border-right: 0;
    border-left: 1px solid var(--line);
  }

  .shell:not(.no-device) .project {
    border-top: 1px solid var(--line);
  }
}

@media (max-width: 719px) {
  .shell,
  .shell.no-device,
  .shell.no-project,
  .shell.no-device.no-project {
    grid-template:
      "mast" auto
      "preview" minmax(0, 1fr)
      / minmax(0, 1fr);
  }

  .mast {
    flex-wrap: wrap;
    padding: 8px;
    gap: 8px;
  }

  .mast button {
    min-height: 44px;
  }

  .mast h1 {
    min-width: 0;
    flex: 1;
  }

  .mast p {
    flex: none;
  }

  .mast .views {
    order: 1;
    width: 100%;
  }

  .mast .views button {
    flex: 1;
  }

  .bar {
    justify-content: flex-start;
    border-bottom: 1px solid var(--line);
    padding: 16px;
  }

  .bar [data-view-preset] {
    width: 100%;
  }

  .bar .check {
    margin-left: 0;
  }

  .bar .hint {
    flex: 1 1 160px;
  }

  .side :is(button, select, input:not([type="checkbox"]), .check, summary) {
    min-height: 44px;
  }

  .vibration {
    padding-top: 8px;
  }

  .vibration :is(button, input:not([type="checkbox"]), .check) {
    min-height: 44px;
  }

  .side summary {
    padding-block: 12px;
  }

  .notice {
    margin: 8px;
  }

  .stage {
    margin: 0;
  }

  .side {
    grid-area: preview;
    z-index: 1;
    border: 0;
    background: var(--bg);
  }
}
`;
