# 1. 브라우저에 첫 화면 띄우기

Windows PC에서 새 프로젝트를 만들고 버튼을 눌러 숫자를 바꿔 봅니다. [Node.js 24](https://nodejs.org/)와 코드 편집기를 준비하세요. npm은 Node.js에 포함돼 있습니다.

## 생성기 버전 확인하기

프로젝트를 둘 폴더에서 PowerShell을 열고 다음 명령을 실행하세요.

```powershell
node --version
npm --version
npm view @remixapp/create version
```

마지막 줄은 npm에서 설치할 수 있는 생성기 버전입니다. 이 실습의 Svelte 템플릿은 **0.5.0부터** 사용할 수 있습니다. `0.4.0`이 나오면 [기본 TypeScript 프로젝트로 시작하기](../quick-start.md)를 참고하세요.

## locker 프로젝트 만들기

현재 폴더에 `locker`라는 하위 폴더가 생깁니다. 같은 이름의 폴더가 있으면 다른 위치에서 시작하세요.

```powershell
npm create @remixapp@latest -- --name locker --version 0.1.0 --template svelte
```

npm이 `@remixapp/create` 설치 여부를 물으면 패키지 이름과 버전을 확인하고 `y`를 입력하세요. 생성기가 프로젝트 파일을 만들고 개발 도구를 설치합니다. `0.1.0`은 지금 만들고 있는 보관함의 첫 버전입니다.

`Created locker`가 보이면 프로젝트로 이동하세요.

```powershell
cd locker
npm ls @remixapp/cli @remixapp/sdk
```

두 패키지가 모두 보여야 합니다. CLI는 개발 서버와 빌드를 담당합니다. SDK는 프로젝트에서 쓸 수 있는 기기 기능을 정의합니다.

이미 파일이 생성된 뒤 의존성 설치만 실패했다면 `locker` 안에서 `npm install`을 실행하세요. 생성기를 다시 실행하면 기존 파일을 덮어쓸 수 있습니다.

## 개발 서버 실행하기

```powershell
npm run dev -- --open
```

브라우저가 열리지 않으면 터미널의 `Local` 주소를 여세요.

1. 미리보기에서 **locker**와 **0.1.0**을 찾으세요.
2. **Pressed 0**을 누르세요. 숫자가 `1`로 바뀝니다.
3. **remixApp dev** 패널에서 **reset**을 누르세요. 숫자가 `0`으로 돌아옵니다.

개발 서버를 켜 둔 채 편집기에서 `locker` 폴더를 여세요. 이 가이드에서 `src/App.svelte` 같은 파일 경로는 이 폴더를 기준으로 합니다.

[다음 장에서 버튼을 보관함 퍼즐로 바꿉니다.](02-puzzle.md)
