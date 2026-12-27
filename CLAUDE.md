# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 프로젝트 개요

2D 멀티플레이어 슈팅 게임(shoot_game)의 Node.js WebSocket 서버.
클라이언트 프로젝트는 형제 디렉토리 `../shoot_game` 에 있으며, 이 서버는
`../shoot_game/map_office.js` 의 맵 데이터를 직접 require 한다.
**클라이언트 저장소가 같은 부모 폴더에 clone 되어 있지 않으면 서버가 기동되지 않는다.**

- 데모: https://shootgame.kimhwan.com/
- 테스트 코드 없음, 린트 설정 없음.

## 명령어

```bash
npm install        # 의존성 설치
npm start          # 서버 실행 (node server.js, 포트 8080)
```

서버는 8080 포트에 HTTP 서버를 띄우고 그 위에 WebSocket(ws 라이브러리)을 올린다.
운영에서는 TLS 를 nginx 관문이 종료하고 평문 8080 으로 프록시하므로 `websocket-server.js` 의 HTTPS 주석은 쓰지 않는다.

## 배포 (Jenkins → Docker → VM)

- `master` 에 push 하면(이 저장소든 `../shoot_game` 이든) Jenkins 잡 `shoot-game`(build.kimhwan.com)이 돈다. 정의는 `Jenkinsfile`.
  두 저장소를 나란히 checkout → `Dockerfile` 의 `test` 스테이지(서버 기동 + `smoke-test.js`) → 이미지
  `akon47/shoot-game-server`, `akon47/shoot-game-web`(클라이언트 저장소의 Dockerfile) 푸시 → shoot-game VM(10.10.10.221,
  사용자 `deploy`, `/srv/shoot-game`)에 `deploy/` 복사 후 `deploy.sh`(compose pull/up) → 배포된 서버에 스모크 테스트.
- 서버 이미지의 빌드 컨텍스트는 **두 저장소를 담은 부모 디렉터리**다(형제 디렉터리 require 때문):
  `docker build -f shoot_game_server/Dockerfile --target runtime -t akon47/shoot-game-server:dev .`
- 채팅 기록 `datas/` 는 VM 의 `/srv/shoot-game/data` 볼륨에 남는다. 컨테이너는 `node` 사용자로 돈다.
- 예전 pm2 + `deploy.sh`(git pull) 방식은 폐기했다. 운영 서버에서 직접 코드를 고치지 말고 커밋해서 배포한다.

## 파일 구성 (책임별 CommonJS 모듈)

| 파일 | 역할 |
|---|---|
| `server.js` | 진입점. WebSocket 연결 수락 + 클라이언트 메시지 라우팅만 담당 |
| `input.js` | 클라이언트가 보낸 값을 거르는 곳. 로그인이 없어 누구나 아무 메시지나 보낼 수 있으므로, 좌표·속도·무기·탄착점 등은 반드시 여기를 거친 값만 쓴다(빠진 값·맵 밖 좌표로 서버가 죽지 않게) |
| `config.js` | 모든 튜닝 상수 (전투/AI/아이템/라운드/채팅). 클라이언트와 동일 값 유지 항목 주석 표시 |
| `state.js` | 공유 컬렉션 `clients`/`aiPlayers`/`monsters` + `forEachPlayer`/`countPlayers`/`resolvePlayer` 헬퍼 |
| `net.js` | `sendAll`(브로드캐스트), `sendTo`(개별), `sendServerChat`, `broadcastUserCount` |
| `chat-store.js` | 채팅 기록 메모리 보관 + `datas/user_chats.json` 영속화 (최근 100개 유지) |
| `combat.js` | 서버 권위 전투: 사격/근접/`applyDamage`/스폰 무적/펠릿 계산 |
| `ai.js` | AI 봇 FSM, 입퇴장, 이동/분리, 시야 판정. `start()`로 기동 |
| `items.js` | 아이템 스폰/획득 판정. `start()`로 기동 |
| `monsters.js` | PvE 침공: 스켈레톤 떼 스폰/추격/접촉공격 + 침공 디렉터(웨이브). `start()`로 기동 |
| `rounds.js` | 라운드 타이머/우승자 발표/킬스트릭 공지, 라운드 모드 로테이션(`MODE_ROTATION`: 개인전·협동 생존전), 판 결과(`round_result`). `start()`로 기동 |
| `leaderboard.js` | 순위표: 사람(USER_)의 하루(KST)별 킬·해골·데스·최고 연속 킬·승리와 생존전 팀 기록을 `datas/leaderboard.json` 에 저장(14일) |
| `bot-chat.js` | 봇 채팅: 상황(입장·킬·죽음·연속 킬·침공·라운드·웨이브·사람 입장)에 맞춘 말, 사람이 없으면 침묵, 속도 제한·반복 금지. 사람 채팅에는 Claude Haiku 로 대답(하루 100회)하고, 사람이 있을 때 5~10분마다 봇끼리 잡담 장면(호출 1건 = 2~4줄, 하루 50회 — 봇이 봇 말에 다시 대답하지 않아 연쇄가 없다). Claude 는 hq 창구(`/run/secrets/hq_llm_token`, 구독) 먼저, 없으면 API 키(`/run/secrets/anthropic_api_key`). 모델 출력은 `이름: 말` 줄만 받아 쓰고 나머지는 버린다. 둘 다 없거나 실패하면 규칙 기반 대답 |
| `websocket-server.js` | HTTP 서버 + ws WebSocketServer 생성 팩토리 (`require(...)(port)`) |
| `map-helper.js` | 맵 그리드 로드, A* 길찾기(pathfinding 패키지), 벽 히트박스→세그먼트 변환 |
| `utils.js` | 기하 유틸: `shootIntersection`, `getDistance`, `getRayIntersection`, `normalizeAngleDeg` |
| `smoke-test.js` | 프로토콜 스모크 테스트 (`npm test`, 서버 실행 중이어야 함) |

의존 방향은 단방향이다: `server.js` → (combat/ai/items/monsters/rounds) → (net/state/config/utils).
**combat ↔ ai 순환 의존이 없도록**, AI 고유의 전투 반응은 플레이어 객체에 붙은 훅으로 처리한다
(`ai.js`의 `createAiPlayer`가 설정, `combat.applyDamage`가 호출):
`onDamaged(attackerId)` 생존 피격 시 어그로, `onScoredKill()` 킬 후 배회 복귀,
`respawn()` 사망 시 서버 직접 리스폰. 사람 플레이어는 훅이 없으므로 자동으로 건너뛴다.

**combat ↔ monsters 도 같은 방식으로 순환을 피한다**: combat 은 monsters 를 require 하지 않고
`state.monsters`만 순회한다. 사격이 몬스터를 맞히면 combat 은 몬스터 객체의 `takeDamage(damage,
shooterId)` 훅만 호출한다. 반대로 몬스터의 접촉 공격은 `monsters → combat.applyDamage` 단방향.

코드 스타일: Prettier 기본 설정(2-space), 각 모듈 상단 `"use strict"`, 상수는 전부 `config.js`로.

## 통신 프로토콜

모든 메시지는 `{ type: string, data: any }` 형태의 JSON 문자열.

- 클라이언트 → 서버: `user_init`, `user_position`, `user_speed`, `user_name`,
  `user_chat`, `user_direction`, `user_character`, `user_weapon`, `user_shoot`,
  `user_melee_attack`, `user_reload`, `user_disconnected`, `echo`, `leaderboard_get`
- 접속한 클라이언트는 시작 화면에서 "게임 시작"을 눌러 `user_init` 을 보낼 때까지 관전 상태다(`spawned=false`, hp 0 — 봇·몬스터가 노리지 않고 다른 사람 목록에 안 나온다).
- 서버 → 클라이언트(브로드캐스트): `user_connected`, `user_count`, `user_hp`,
  `user_die`, `user_kill`, `user_death`, `user_chat`, `user_chat_history`, `id`,
  `item_list`(접속 시 스냅샷)/`item_spawn`/`item_picked`, `round_info`,
  `server_notice`(킬스트릭/라운드/침공 공지 — `{key, params}` 구조, 문구는 클라이언트
  locale_class.js 가 언어별로 렌더링), `ammo_refill`(획득자에게만 단독 전송),
  `monster_list`(접속 시 스냅샷)/`monster_spawn`/`monster_positions`(30fps 묶음)/
  `monster_hp`/`monster_attack`/`monster_die`(PvE 침공, 100% 서버 권위),
  `round_info`(`remainMs`, `map`, `mode`, `wave`), `round_result`(라운드 끝, 사람마다: 순위·킬·데스·최고 연속 킬·상위 3명·다음 맵/모드),
  `leaderboard`(접속 시·라운드 끝·요청 시: `today`/`week`/`survival`), `wave_info`(생존전 웨이브 `{wave, cleared, remaining}`),
  `server_notice` 키 추가: `survival_start`, `survival_end`, `wave_start`, `wave_cleared`
- 협동 생존전(`mode: "survival"`, 세 판에 한 번): 사람·봇끼리 피해 없음(`combat.applyDamage`), 봇은 몬스터만 노림, 일반 침공은 쉬고
  `monsters.js` 의 생존 디렉터가 웨이브를 이어 보낸다(웨이브마다 수·체력·속도 증가). 팀이 버틴 웨이브 수가 순위표의 생존 기록이 된다.
  외에 위 상태 메시지들을 그대로 중계
- `user_shoot`의 `data.targetPoints`는 배열(샷건 펠릿 7개, 그 외 1개).
  펠릿마다 `shootProcess`를 호출한다. 클라·서버의 `SHOTGUN_PELLET_COUNT`/산탄각은 동일 값 유지.
- `user_connected`의 `protectedMs`: 남은 스폰 무적 시간(ms). `user_init`/AI 스폰·리스폰 시
  `invincibleUntil`이 설정되며, 무적 대상은 사격/근접 타겟팅에서 제외된다(`isProtected`).
- 프로토콜 스모크 테스트: 서버 실행 후 `node smoke-test.js` (펠릿/근접/장전/아이템/라운드 메시지 검증)

패턴: 클라이언트가 자기 상태 변경을 보내면 서버는 해당 클라이언트 객체에 저장 후
`sendAll(type, data)`로 전원에게 재방송한다. AI 봇도 동일한 `user_*` 메시지 타입을
사용하므로 클라이언트는 사람/AI를 구분하지 않는다 (id 접두사 `USER_` / `AI_`만 다름).

## 핵심 구현 패턴 (수정 시 반드시 인지할 것)

### 1. 배열을 맵처럼 쓰는 컬렉션 패턴
`clients`와 `aiPlayers`(state.js)는 `[]`로 선언되지만 실제로는 두 가지를 동시에 담는다:
- 숫자 인덱스: id 문자열 목록 (`clients.push(id)`)
- 문자열 키: 플레이어 객체 (`clients[id] = { ... }`)

**순회는 직접 루프 대신 반드시 `state.forEachPlayer(collection, fn)`을 사용한다**
(undefined 체크 내장). 개수는 `state.countPlayers()`, id 조회는 `state.resolvePlayer(id)`
(사람/AI 구분 없이 찾음 — id 접두사 `USER_`/`AI_`가 달라 충돌 없음).
제거 시에는 문자열 키 delete + 숫자 인덱스 splice 둘 다 처리한다 (server.js close 핸들러,
ai.js `removeAiPlayer` 참고).

### 2. 서버 권위(authoritative) 피격 판정 (combat.js)
`shootProcess()`가 총알을 선분(머즐→타겟)으로 보고 모든 플레이어의 AABB로 1차 필터 후
`shootIntersection`(선분-원, 반지름 `HIT_RADIUS`)으로 최종 판정. 가장 가까운 대상 하나만 피격.
무기별 데미지는 `config.WEAPON_DAMAGE`: handgun 10 / rifle 15 / shotgun 8(펠릿당, 1회 7펠릿).
근접 공격은 `meleeAttackProcess()`: 전방 ±60도·56px 내 가장 가까운 대상에게
knife 50 / 그 외 무기 20 데미지.

데미지 적용~사망/킬/데스/킬스트릭은 `applyDamage()` 한 곳에 공통화되어 있다.
사격·근접 모두 이 함수를 거치며, 스폰 무적(`isProtected`) 대상은 타겟팅 단계에서 제외된다.

- 사람 사망: `user_die` + 킬/데스 카운트 전파 (리스폰은 클라이언트가 처리)
- AI 사망: `respawn()` 훅으로 서버가 즉시 hp 100 리셋 + 랜덤 위치 + `user_connected` 재전송
- 킬스트릭: `KILLSTREAK_MILESTONES`(3/5/7/10킬) 달성 시 공지(rounds.js `announceKill`),
  스트릭 보유자 처치 시 저지 공지. 공지는 `net.sendServerNotice(key, params)`로 보낸다 —
  문자열 조립/이스케이프는 서버가 하지 않고 클라이언트 locale_class.js 가 담당한다.
  새 공지 key를 추가하면 클라이언트 `LOCALE_STRINGS`(en/ko)에도 추가해야 한다.

### 2-1. 라운드 (rounds.js) / 아이템 (items.js)
- 라운드: `ROUND_DURATION`(10분)마다 `endRound()`가 우승자 공지 후 전원 킬/데스/스트릭 리셋.
  `round_info`(남은 ms)는 접속 시 + 10초마다 브로드캐스트, 사이는 클라이언트가 로컬 카운트다운.
- 아이템: `items` 맵(`ITEM_` id)에 메드킷/탄약 상자를 보관. 12~25초 간격 스폰(최대 6개),
  100ms 간격 `checkItemPickups()`가 거리 28px 이내 획득 판정. 메드킷은 hp<100인 대상만,
  AI는 메드킷만 줍는다. 탄약은 클라이언트 권위라 획득자에게 `ammo_refill`만 보낸다.

### 2-2. PvE 침공 — 스켈레톤 떼 (monsters.js)
주기적으로 스켈레톤 무리가 난입해 가장 가까운 플레이어(사람+봇)를 추격·접촉 공격하는 PvE 이벤트.
몬스터는 사람/봇과 분리된 `state.monsters` 컬렉션(`MONSTER_` id)에 두며, 100% 서버 권위로
전용 `monster_*` 프로토콜로만 전파한다 (user_* 와 섞지 않음). 모든 동작 파라미터는 `config.js`의
`MONSTER_*`/`INVASION_*` 상수.

- **침공 디렉터**: `INVASION_INTERVAL_MIN~MAX`(3~5분) 간격마다 `startInvasion()` → 사이렌 공지
  (`invasion_incoming`) → `INVASION_WARN_DELAY`(5초) 후 웨이브 스폰. 웨이브는 `INVASION_WAVES`(3)회,
  `INVASION_WAVE_INTERVAL`(14초) 간격. 웨이브당 마릿수 = `INVASION_BASE_COUNT` + 전투원수×
  `INVASION_PER_COMBATANT` (동시 생존 상한 `INVASION_MAX_ALIVE`). 모든 웨이브 등장 후 전멸하면
  `invasion_cleared` 공지하고 종료(`checkInvasionCleared`), `INVASION_DURATION_MAX`(100초) 초과 시 강제 종료.
- **추격/공격**: 30fps 단일 루프. 벽을 무시하고(`findNearestTarget`) 가장 가까운 산 플레이어를 고르되
  경로는 map-helper A*(`setDestinationPath`)로 우회. `MONSTER_ATTACK_RANGE`(46px) 안에서
  `MONSTER_ATTACK_INTERVAL`(0.8초) 쿨다운마다 `monster_attack` 브로드캐스트 + `combat.applyDamage`
  (provider `"monster"`, weapon `"melee"`). 위치는 매 틱 `monster_positions` 한 묶음으로 전파.
- **피격/처치**: 사격이 몬스터를 맞히면 combat 이 `monster.takeDamage()` 훅 호출 → hp 차감
  (`monster_hp`), 사망 시 `monster_die` + 처치자에게 킬 점수(`MONSTER_KILL_SCORE`)·킬스트릭 가산.
  `resolvePlayer`는 몬스터를 제외하므로 **몬스터가 플레이어를 죽여도 킬 크레딧이 가지 않는다**.
- **봇 참전**: ai.js 가 시야/타겟 후보에 `state.monsters`를 포함하고 `resolveTarget`으로 몬스터까지
  해석한다 → 봇도 스켈레톤을 적으로 보고 사격하고, 몬스터에게 맞으면 반격(aiAggro).
- **맵 교체**: 라운드 종료(맵 좌표계가 바뀜) 시 `resetForNewMap()`이 침공을 중단하고 몬스터를 모두 정리한다
  (server.js `rounds.onRoundEnd` 훅). 클라이언트는 `MonsterManagerClass`가 보관·보간·렌더링만 한다.

### 3. AI 봇 FSM과 입퇴장 시스템
AI는 사람처럼 보이도록 **주기적으로 입퇴장**한다 (동작 파라미터는 server.js 상단 `AI_*` 상수):
- 서버 시작 시 `AI_MIN_COUNT`(2명)로 시작, `scheduleNextAiJoin()`이 20~80초 간격으로
  입장 시도 (최대 `AI_MAX_COUNT` 10명)
- 각 봇은 2~7분(`leaveTime`) 머문 후 퇴장. 최소 인원 이하로 떨어지면 퇴장을 미룬다
- 이름은 `aiNamePool`(한/영 혼합)에서 중복 없이 선택, 무기/캐릭터(0~99)는 랜덤
- 입장 시 40% 확률로 인사, 퇴장 전 35% 확률로 작별 채팅 (`sendAiChat` — 유저 채팅과
  동일하게 기록/브로드캐스트됨)
- `user_count`는 실유저+AI 합산으로 브로드캐스트 (`broadcastUserCount()`)
- 퇴장 시 `removeAiPlayer()`가 문자열 키 삭제 + 숫자 인덱스 splice 둘 다 처리 (누수 방지)

모든 봇은 하나의 전역 `setInterval` 60fps 루프에서 `aiProcess(aiPlayer, now)`로 처리된다.

- 상태: `roam` → `chase` → `attack` (`aiPlayer.fsm.state`)
- 타겟은 객체 참조가 아니라 **id**(`fsm.targetId`)로 보관하고 매 틱 `state.resolvePlayer()`로
  다시 찾는다 — 접속 종료/사망한 타겟이 자동 무효화됨 (과거 유령 추격 버그의 원인)
- `roam`: 0.5% 확률로 랜덤 목적지 A* 경로, 아니면 제자리 회전 정찰. 적 발견 시 chase
- `chase`: 타겟 추격. 시야를 놓치면 마지막 목격 지점(`lastSeenX/Y`)을 수색하고,
  `AI_TARGET_LOST_TIMEOUT`(2.5초) 경과 또는 목격 지점 도착 시 roam 복귀.
  교전 거리(`AI_ATTACK_RANGE` 380px) 진입 시 attack
- `attack`: 정지 후 타겟 조준(타겟 방향 ±25도 이내일 때만 400ms 간격 사격).
  너무 가까우면(`AI_RETREAT_RANGE` 120px) 후퇴, 멀어지면 chase 복귀(히스테리시스 +80px)
- A* 재계산은 `AI_REPATH_INTERVAL`(300ms) 쿨다운으로 제한 (`repathToPoint`)
- **분리(separation)**: `applySeparation()`이 매 틱 다른 플레이어와 32px 미만으로 겹치면
  봇을 밀어낸다. 완전히 겹치면 탈출 방향을 고정(`separationEscapeAngle`)해 랜덤워크 방지,
  idle 상태면 destination도 같이 옮겨야 함(안 옮기면 aiMove가 도로 끌어당김 — 주석 참고)
- 피격 시 `aiAggro()`로 시야 밖 공격자에게도 즉시 반응 (방향 전환 + chase)
- 시야 판정 `getPlayersInSight()`: 전방 ±55도 부채꼴, 거리 700, `mapSegments`(벽 세그먼트)와
  레이 교차 검사로 벽 뒤 차폐 처리. 거리순 정렬 반환
- AI가 킬을 올리면 `onScoredKill` 훅이 `resetToRoam()`을 호출한다 (combat → 훅 → ai)
- 방향 회전은 `turnToward()`/`normalizeAngleDeg()`(utils.js)로 ±180 wrap 처리 (가까운 쪽으로 회전)

### 4. 맵 / 길찾기 / 라운드 로테이션 (map-helper.js)
- 모듈 로드 시점에 `config.MAP_ROTATION`의 모든 맵(`../shoot_game/map_{name}.js`)을 읽어
  맵별 pathfinding Grid/`walkablePositions`/세그먼트를 구축하고 "활성 맵"을 전환한다.
  활성 맵 의존 함수: `getWalkableRandomPosition`/`isWalkablePosition`/`set*DestinationPath`/
  `getMapSegments`(시야 레이캐스트 — 배열을 직접 import 하지 말고 매번 호출할 것).
- 라운드가 끝나면 rounds.js 가 `MAP_ROTATION` 순서대로 `setActiveMap()` 후
  `map_changed` 공지 + `onRoundEnd` 훅 실행(server.js 가 AI 리스폰/아이템 재배치 등록).
  클라이언트는 `round_info.map`을 보고 스스로 새 맵에서 리스폰(user_init)한다.
  접속 시에는 `round_info`를 `id`보다 먼저 보내야 첫 스폰 맵이 맞는다 (server.js 주석 참고).
- `findMapHitBoxes()`: 벽 타일을 그리디하게 직사각형(최대 32x32 타일)으로 묶고,
  `createSegments()`가 중복 변을 제거해 시야 레이캐스트용 세그먼트 생성
- 좌표계 주의: 길찾기는 타일 단위, 게임 로직은 픽셀 단위
  (`tile_width`/`tile_height` 곱·나눗셈으로 변환)
- `findPath`는 매번 `grid.clone()` 사용 (A*가 그리드를 변형하기 때문)
- 새 맵 추가: 클라이언트 `tools/generate_maps.js`로 생성 → 클라 framework.js/map_registry.js
  등록 → 서버 `MAP_ROTATION`에 추가 (이름이 곧 파일명/프로토콜 키)

### 5. 채팅
`user_chat` 수신 시 `<`/`>`를 HTML 엔티티로 이스케이프(XSS 방지) 후 브로드캐스트하고
`chat-store.append()`로 파일에 남긴다. `/`로 시작하는 메시지는 명령어로 예약(미구현, 무시됨).

## 알려진 특이점

- 커밋 메시지는 한/영 혼용, 코드 주석은 주로 한국어
