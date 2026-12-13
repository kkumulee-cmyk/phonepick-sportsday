# 폰픽 운동회 — 작업 지침

QR로 참가자 폰이 컨트롤러가 되는 실내 운동회(프로토타입). 자세한 기능·종목 설명은 README.md — **통째로 읽지 말고 필요한 절만.**

## 구조
- `server.js`: Express + Socket.IO. 방·경기 상태를 **메모리**에 두고 0.1초 틱으로 전송. 종목 상수는 `EVENTS`, 입력 처리 `applyInput`, 경기 시작 `startEvent`, 순위 `rankPlayers`.
- `public/`: `admin.*`(관리자 콘솔), `display.*`(메인 스크린), `play.*`(참가자 폰), `sound.js`(Web Audio 합성, 오디오 파일 없음), `common.*`.
- 실행: `npm install` → `npm start` → http://localhost:3000/admin.html (혼자 테스트는 관리자 콘솔의 🤖 봇 추가). 자동 테스트는 없음.

## 꼭 지킬 것
- 폰은 센서 원시값 대신 걸음·탭·음량만 초당 10회 전송 — 서버 1대로 200명 안팎을 버티는 설계를 유지.
- 입력 속도 제한(`takeTokens`)과 "OX 정답은 공개 전까지 폰에 보내지 않기"를 지키기.
- 마이크 종목(함성·풍선) 중에는 BGM·효과음을 끄기(스피커 소리가 마이크에 들어감).
- 동작 센서·마이크는 https에서만 동작.
- 서버 재시작 = 방·점수 삭제. `render.yaml`의 `numInstances: 1`, `autoDeploy: false`는 바꾸지 않기.
- 팀 인원이 달라도 공정하게 **팀 평균**으로 채점.

## 승인이 먼저 필요한 일
- Render 배포·`render.yaml` 변경, git push, 새 패키지 설치.

## 끝날 때
- `node --check`로 문법 확인 + 가능하면 서버를 띄워 해당 화면 확인. 못 한 것은 못 했다고 말하기.
- 결과는 쉬운 한국어로 짧게.
