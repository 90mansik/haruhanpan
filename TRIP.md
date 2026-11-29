# 하루여행 — 설계 메모와 인수인계

> 하루한판에 붙일 **세 번째 앱**(홈 런처의 하루한판 · 하루가계부 옆 카드). 2026-11-28 기준 **1차 완성 (서버·화면·오프라인), 운영 미배포** (16절).
> 새 세션은 이 파일부터 읽고 "16. 다음 할 일"부터 진행한다. 운영·배포 일반 사항은 `WORKLOG.md`.

## 1. 정한 것

| 항목 | 결정 |
|---|---|
| 위치 | 홈(`/`)의 세 번째 앱 **"하루여행"** (`/trip` 같은 별도 화면). 하루한판 탭이 아님 |
| 계정·공간 | 하루한판과 **같은 계정·공간** 사용. 함께 가는 사람 = 팀 공간 멤버 (초대 그대로) |
| 일정 | **1일차, 2일차, 3일차…** 여행 기간을 넣으면 날짜별 탭 자동 생성 |
| 지도 | **1차는 지도 없이** 장소 이름·주소 직접 입력 + "구글맵에서 보기/길찾기" 링크(API 키 불필요, 무료). **지도 넣기(Maps JavaScript API + Places 자동완성)는 2차** — 2026-11-28 사용자 결정 (결제 계정·카드 등록, 할당량 초과 시 자동 청구 부담) |
| 티켓 | 비행기표·숙소·입장권 **이미지와 PDF** 올려서 보기 ("티켓함"), 일정 장소에 연결 가능 |
| 해외 | **지원**: 경비에 통화·환율(직접 입력), 일정에 현지 시간 |
| 오프라인 | **보기 가능**: 일정·예약·메모·티켓(이미지·PDF)을 휴대폰에 저장. 고치기는 온라인에서만 (1차) |
| 참고 서비스 | 트리플 같은 **흐름**(일자별 일정 + 지도 + 장소 검색). 화면·이름·로고는 베끼지 않고 하루한판 Neutral 디자인으로 새로 만든다 |
| 디자인 | 하루한판과 같은 Astryx Neutral 토큰 (`style.css` 의 `--bg`, `--surface`, `--accent` …), Figtree + Pretendard |

## 2. 미리보기 (목업 캔버스)

https://claude.ai/artifact/7Zu8AC3yjRXZEJ7NuqikbQ (사용자 소유, 비공개)

| # | 화면 | 내용 |
|---|---|---|
| 1 | 일정표 (컴퓨터, 1280) | 상단 여행 정보·멤버·"오프라인 저장됨"·티켓함/준비물/경비 버튼, **일차 탭**, 왼쪽 시간순 장소(분류 색, 메모, 이동 방법, 연결 티켓, ⠿ 끌기), 오른쪽 **지도(번호 핀 + 점선 동선)**, "구글맵에서 길찾기". 일차 탭을 누르면 바뀜(동작함) |
| 2 | 일정표 (휴대폰) | 일차 칩, 작은 지도(누르면 크게), 장소 목록, 티켓 바로 열기, 아래 탭(일정·지도·티켓·경비), + 장소 추가. Tweak "오프라인": 상단 검정 띠 "12/17 22:10에 저장한 일정 · 보기만", 지도 자리에 안내 |
| 3 | 지도 (휴대폰) | 전체 지도 + 일차 전환, 핀 누르면 아래 시트(이름·일차·시간·주소·영업시간·티켓·다음 이동), 구글맵 길찾기 / 입장권 보기 |
| 4 | 장소 추가 | Google 장소 검색 자동완성 결과 → 시간·분류·메모 → "2일차 맨 끝에 추가" |
| 5 | 티켓함 | 분류 칩(항공·숙소·교통·입장권), 일차별 묶음, PDF/사진 썸네일, 오프라인 저장 체크, 올리기 |
| 6 | 티켓 크게 보기 | 어두운 배경, 여러 장 넘기기, 공유·저장, "화면 밝게(QR 찍을 때)", 연결된 일정으로 |
| 7 | 경비·정산 | 엔화 합계 + 원화 환산(환율 직접 입력 "100엔 = 905원"), 사람별 낸 돈, **자동 정산 "영희 → 철수 ¥6,500"**, 일차별 내역(낸 사람·나눔), "하루가계부로 보내기", 쓴 돈 기록 |

예시 데이터: 도쿄 3박 4일 (12/18–12/21), 팀 "우리집"(철수·영희). 분류 색: 관광 파랑, 식사 주황, 쇼핑 초록, 숙소 보라, 이동 회색. 일차 색: `--s1` ~ `--s4`.

## 3. 기능 범위 (1차)

1. **여행**: 제목, 여행지, 시작~끝 날짜, 공간(개인/팀), 현지 시간대, 기본 통화
2. **일정**: 일차별 장소 목록 — 시간, 이름, 분류, 메모, 주소, 좌표(place_id, lat/lng), 다음 장소까지 이동 메모(수단·시간). 끌어서 순서 바꾸기·다른 일차로 옮기기
3. **구글맵 링크** (지도 대신, 키 없음): 장소마다 "구글맵에서 보기" `https://www.google.com/maps/search/?api=1&query=<검색어>` · "길찾기" `https://www.google.com/maps/dir/?api=1&destination=<검색어>`. 검색어는 좌표 > 주소 > 이름 중 하나만 (이름+주소를 붙이면 구글이 못 찾는 경우가 많았음). 일차 전체 동선은 `dir/?api=1&origin=…&destination=…&waypoints=a|b|c` (경유지 최대 9개 정도) 로 "이 날 동선 구글맵에서 보기" — **주소(좌표) 있는 장소만** 잇는다 ("자유여행" 같은 항목이 끼면 경로가 깨짐)
4. **장소 입력**: 이름·주소 직접 입력 (자동완성 없음). `place_id`·`lat`·`lng` 칸은 DB에 비워 두고 2차 지도 때 채운다
5. **티켓함**: 이미지(PNG/JPEG/GIF/WebP) + **PDF** 업로드, 분류, 메모(예약번호 등), 일정 장소 연결, 크게 보기.
   사진은 PDF 로 바꾸지 않고 그대로 (한 티켓에 여러 장). 휴대폰은 `<input type=file accept="image/*,application/pdf">` 로 카메라·사진 보관함·파일 선택.
   **올리기 전에 화면에서 사진 줄이기** (2026-11-28 결정): 긴 변 약 2000px, JPEG 품질 0.85 정도로 canvas 축소 — QR·바코드가 읽히는지 확인. PDF·작은 사진은 그대로
6. **준비물**: 체크리스트(기본 목록 + 사람별 담당) — 하루한판 할 일과 비슷하게
7. **경비**: 금액·통화·환율·낸 사람·나눌 사람, 일차, 분류, 티켓 연결. **정산**: 최소 송금 횟수로 "누가 누구에게 얼마"
8. **연결**: 여행 기간을 하루한판 달력에 표시, 경비를 하루가계부로 보내기(가계부 권한 있는 사람만, `users.ledger`)
9. **오프라인 보기** (아래 7절)

나중(2차~): **지도 넣기(6절: 핀·동선 + Places 자동완성)**, 오프라인에서 고치기 + 다시 연결 시 맞추기, 일정 공유 링크(읽기 전용), 여행 템플릿/복사, 장소 사진, 날씨.

## 4. 데이터 (서버 — Flyway V11, 2026-11-28 구현. 처음 초안은 아래 코드 블록)

```
trips          id, space_id, title, destination, start_date, end_date, timezone, currency, created_by, version …
trip_places    id, trip_id, day_no(1~), sort_no, time, name, category, memo, address, place_id, lat, lng,
               move_mode, move_minutes, move_memo, version
trip_tickets   id, trip_id, file_id(→ 첨부 파일), category, title, memo, day_no, place_id(일정 연결), sort_no
trip_checks    id, trip_id, title, assignee, done, sort_no          (준비물)
trip_expenses  id, trip_id, day_no, title, category, amount(원 단위 아님: 통화 최소 단위), currency, rate_to_krw,
               paid_by, split_with(멤버 id 목록), ticket_id, created_by, version
```

- **구현 (V11__trip.sql, 패키지 `trip/`)** — 초안에서 바뀐 점:
  - 하위 표에도 `space_id` (모든 쿼리를 공간으로 묶음). 공통 컬럼 created_by/updated_by/created_at/updated_at/version.
  - `trips.rate_to_krw` 추가 (여행 기본 환율, "100엔 = 905원" → 9.05). 경비 환율이 비면 이것을 쓴다.
  - 장소 시간 컬럼은 `start_time`(HH:mm). 분류: 장소 sight·food·shop·stay·move·etc / 이동 walk·transit·car·taxi·flight·etc /
    티켓 flight·stay·transit·entry·etc / 경비 food·transit·stay·sight·shop·etc (모르는 값은 etc).
  - 티켓은 `file_ids`(줄바꿈 목록, 1~10장), 장소 연결은 `place_ref`, 경비의 티켓 연결은 `ticket_ref` (Google place_id 와 헷갈리지 않게).
  - 경비 `paid_by` 비면 저장한 사람, `split_with` 비면 **정산 시점의 공간 멤버 모두**. 통화 비면 여행 통화.
  - 여행 최대 60일. 기간을 줄이면 넘치는 일차의 장소·티켓·경비는 마지막 일차로 (장소는 기존 장소 뒤에 원래 순서대로).
- `TripPart` enum(장소·티켓·준비물·경비 ↔ 표·컬럼, `data/Collection` 과 같은 방식) + `TripRepository`(제네릭 upsert, version 409) + `TripService`(권한·입력 검사).
  권한은 `SpaceService.require` — 보기 viewer, 고치기 editor. 가계부와 달리 사이트 권한 없음.
- **정산** `Settlement` (순수 함수, `SettlementTest`): **통화마다 따로** 정산 (엔은 엔으로, 환율 불필요). 나머지 최소 단위는 id 순 앞사람이 더 냄.
  송금은 가장 많이 받을 사람 ↔ 가장 많이 낼 사람 차례로 짝짓기 (사람 수 − 1 번 이하). 원화 합계 `totalKrw` 는 경비 환율 → KRW 면 1 → 여행 통화면 여행 환율,
  셋 다 없으면 빼고 `unconverted` 로 셈.
- 공간 삭제(`SpaceRepository.deleteCascade`)·일일 백업(`BackupService`, 공간마다 `trip`)에 포함.

### API (`TripController`)

```
GET    /api/trip/meta                                    {me, spaces(+members), trips}
GET    /api/trip/spaces/{sid}/trips/{tid}                {trip, places, tickets, checks, expenses, settlement}  ← 오프라인 저장도 이 응답 그대로
PUT    /api/trip/spaces/{sid}/trips/{tid}                여행 저장 → {version} (version 다르면 409 {version})
DELETE /api/trip/spaces/{sid}/trips/{tid}                딸린 것·티켓 파일까지
PUT    /api/trip/spaces/{sid}/trips/{tid}/places/order   [[1일차 id…],[2일차 id…]]  순서만 — version 안 올림
PUT    /api/trip/spaces/{sid}/trips/{tid}/{part}/{id}    part = places·tickets·checks·expenses → {version}
DELETE /api/trip/spaces/{sid}/trips/{tid}/{part}/{id}    티켓이면 파일도 삭제, 지운 장소·티켓을 가리키던 연결은 끊음
POST   /api/trip/spaces/{sid}/trips/{tid}/expenses/to-ledger  {ledgerSpace, ids, mineOnly, major} → {sent, skipped:[{id, reason}]}
```
- **하루가계부로 보내기** (V12 `trip_expenses.ledger_ref`): 하루가계부 권한(`users.ledger`) + 가계부 공간 편집 권한 필요. 변동지출, 대분류 기본 "여행",
  날짜 = 그 일차(없으면 첫날), 내용 "여행 이름 · 경비 내용", 원화 환산(정산과 같은 환율 규칙, 반올림). 내 몫만/전체. 이미 보낸 것·환율 없음·내 몫 없음은 건너뜀.
  `ledger_ref` 는 `TripPart` 의 읽기 전용 컬럼이라 경비를 고쳐도 남는다. 가계부 내역을 지워도 "보냄" 표시는 그대로 (다시 보내려면 경비를 새로 만들기).
- `/api/all`(하루한판) 에도 `trips` (달력 띠·홈 카드).
- id 는 화면이 만든다 (가계부와 같음). 티켓 파일은 먼저 `POST /api/spaces/{sid}/files`(위키 첨부) 로 올리고 받은 id 를 `fileIds` 에. 다른 공간 파일은 거부.
- 금액 `amount` 는 통화 최소 단위 정수 (엔 1, 달러 센트). 화면은 `Intl.NumberFormat(…, {style:'currency'})` 의 자릿수로 바꿔 보여 준다.
- 저장 후 기간을 줄였다면 화면은 여행을 다시 받는다 (옮겨진 항목의 version 이 올라감).

## 5. 첨부 파일 (티켓)

- 하루위키의 `WikiFiles`/`WikiFileController` 를 넓혀 쓴다 (클래스 이름은 그대로, 주석만 "첨부 파일").
  - PNG/JPEG/GIF/WebP 매직 바이트 검사, 10MB, `dataDir/files/{id}`, 그 공간 VIEWER 만 `GET /files/{id}`, nosniff + `CSP default-src 'none'`.
  - ✅ **PDF**: `POST /api/spaces/{sid}/files?kind=ticket` 일 때만 받는다 (`%PDF-` 매직 바이트, 위키 이미지 도구는 그대로 이미지만).
    응답 `Content-Type: application/pdf` + `Content-Disposition: inline`, 파일 전용 CSP 는 빼고 사이트 기본 CSP 만 (`'none'`·sandbox 면 Chrome PDF 보기가 막힘).
    사이트 CSP 가 `frame-ancestors 'none'` 이라 화면 안에 끼워 넣지 않고 **새 탭으로 연다**. 업로드 응답에 `mime` 추가.
  - ✅ `purgeUnreferenced` 가 `trip_tickets.file_ids` 도 참조로 인정 (16절 1번에서 같이 함).
  - ✅ 여행·티켓 삭제 시 파일도 삭제 (`WikiFiles.delete`), 공간 삭제 시 `deleteAllIn`. 여행은 다른 공간으로 옮기는 기능 없음 (1차).
- 크기: 티켓 PDF 는 보통 수백 KB. 한도 10MB 유지(필요하면 PDF 만 20MB).

## 6. Google 지도 (2차 — 1차에서는 하지 않음)

> 2026-11-28: 1차는 지도·자동완성 없이 간다(3절 3·4번). 아래는 2차에서 붙일 때의 메모.
> 가격(2025-03~): $200 크레딧 없어지고 SKU별 월 무료 호출(Essentials 10,000 / Pro 5,000 / Enterprise 1,000). 지도 로드 Essentials, 장소 상세의 **영업시간·평점은 Enterprise(월 1,000)**. 넘으면 멈추지 않고 청구 → **API별 할당량(Quotas) 상한**을 꼭 낮게 걸 것 (예산 알림은 알림만). 붙일 때 공식 가격표 다시 확인.

- 사용자가 Google Cloud 에서 직접 준비 (안내 필요):
  1. 프로젝트 만들기 → 결제 계정 연결 (카드 등록. 개인 사용량은 무료 사용량 안에서 끝나는 수준)
  2. API 사용 설정: **Maps JavaScript API**, **Places API (New)** (자동완성·장소 정보)
  3. API 키 만들기 → **애플리케이션 제한: HTTP 리퍼러** `https://haruhanpan.duckdns.org/*`, `http://127.0.0.1:8765/*`
     / **API 제한**: 위 두 API 만
  4. (선택) 예산 알림 설정
- 키는 **브라우저에 노출되는 값**이라 리퍼러 제한이 보안의 핵심. 저장소(공개)에는 넣지 않고 서버 환경 변수
  (`/etc/haruhanpan.env`, 로컬 `local.env`)에서 읽어 화면에 내려준다. 비밀값 아님이지만 공개 저장소에 박지 않는다.
- 비용 줄이기: 장소를 저장할 때 좌표·주소·place_id 를 DB에 보관하고, 목록·지도 표시는 저장값으로 (Place Details 재호출 금지). 자동완성은 세션 토큰 사용.
- 오프라인: **Google 지도 화면은 저장 불가(약관)** → 오프라인이면 지도 자리에 안내 + 목록·주소만. 오프라인 지도가 필요하면 구글맵 앱에서 지역 다운로드를 안내.
- CSP: 지금 앱 페이지에 CSP 헤더가 있다면 `maps.googleapis.com`, `maps.gstatic.com` 등 허용 필요 (확인할 것).

## 7. 오프라인 보기 (구현됨)

- `sw.js` VERSION **haru-v4**: `/trip` 화면 이동과 `trip.js`·`style.css`·`theme.js`·`menu.js`·`favicon.svg`·`manifest.json` 은 **네트워크 우선**,
  받을 때마다 저장(로그인 화면으로 넘어간 응답은 저장 안 함), 서버에 닿지 않을 때만 저장본. `/files/*` 는 실패하면 `haru-trip-files` 저장본.
  하루한판·가계부는 예전처럼 저장하지 않는다. activate 때 `haru-v4`·`haru-trip-data`·`haru-trip-files` 외의 캐시만 지운다.
- 저장 대상: 여행 응답 JSON 과 목록(meta) → Cache Storage `haru-trip-data` (IndexedDB 대신 — 응답 하나를 통째로 두면 돼서 더 단순), 티켓 파일 → `haru-trip-files`.
- 언제: **머리글의 "📥 오프라인 저장" 을 누른 여행만** 저장 (예전엔 열 때마다 모든 여행을 저장 → 폰에 쌓여서 2026-11-29 변경). 저장해 둔 여행은 열 때마다 최신으로 덮어쓰고, 지난 저장본에만 있던 티켓 파일은 지운다. 저장 뒤 머리글은 "📥 오프라인 저장됨 · 티켓 N개 · 시각". 출발 2주 전~여행 끝까지 저장 안 했으면 버튼을 강조 + "아직 저장 안 함". ⋯ 메뉴에서 다시 저장 / 저장 해제. 여행을 지우면 저장본도 지운다.
- 오프라인 상태 표시: 상단 띠 "오프라인 · ○○에 저장한 일정 (보기만 가능)", 편집 버튼 숨김.
- iPhone: 홈 화면 앱(PWA)으로 쓰면 저장이 잘 유지되지만, 몇 주 열지 않으면 iOS 가 지울 수 있다 → 출발 전 한 번 열기 안내.

## 8. 화면 구조 (구현됨)

- 정적 파일: `trip.html`, `trip.js` (`ledger.js` 구조), 공용 `style.css`(맨 끝 "하루여행" 절, `tp-` 접두어), `theme.js`, `menu.js`. 주소 `/trip` (`PageController`).
- `/trip` 여행 목록(다가오는·지난, D-day) → `/trip?space=&id=` 여행: 머리글(이름·기간·현지 시각(한국과 다를 때)·멤버·저장 상태) + 탭 **일정 · 티켓 · 준비물 · 경비**.
  목업과 달리 휴대폰 아래 탭 바·서랍은 만들지 않고 같은 탭 줄을 휴대폰 폭에 맞춰 늘린다 (탭 4개라 충분).
  - 일정: 일차 칩, 장소 카드(번호·시간·분류 색·주소·메모·구글맵/길찾기·연결 티켓), 사이 이동 메모, "이 날 동선 구글맵에서 보기". ⠿ 끌어 순서·일차 칩에 놓아 다른 날로.
    휴대폰은 장소를 눌러 창에서 일차 바꾸기·▲▼.
  - 티켓: 분류 칩, 일차별 묶음, 썸네일(PDF 는 표시만), 올리기(여러 장 → 한 티켓), 크게 보기(어두운 화면, 넘기기·밀기, "화면 밝게" = 흰 바탕 + 화면 꺼짐 방지 Wake Lock, 연결된 일정으로, 저장·열기).
  - 준비물: 진행 막대, 추가 줄(팀이면 담당), 기본 목록 넣기, 체크·고치기·지우기.
  - 경비: 일차별 목록(원화 환산 함께), 합계(원화), 통화별 정산(멤버 2명 이상일 때 송금 줄 + 사람별 낸 돈/몫), 하루가계부로 보내기(가계부 권한 있을 때).
- 홈 카드(`home.js`): 진행 중이거나 가장 가까운 여행의 D-day·기간, 누르면 그 여행으로. 앱 카드는 `auto-fit` 으로 2~3개.
- 하루한판 달력: 여행 기간에 보라(`--s7`) 띠 "🧳 이름", 누르면 그 여행. 선택한 날 옆 칸에 "하루여행 · n일차". 상단 바에 🧳 하루여행 링크.

## 16. 다음 할 일 (순서대로)

1. [x] DB 설계 확정 + Flyway V11, 서버 API(여행·장소·티켓·준비물·경비 CRUD, 권한, version, 정산) + 테스트
2. [x] 첨부 파일 PDF 지원 + 테스트
3. [x] `trip.html/js` + `/trip`: 여행 목록·만들기, 일차 탭 일정표(끌어 옮기기), 장소 추가(직접 입력), 구글맵 보기/길찾기 링크
4. [x] 티켓함(올리기 전 사진 줄이기: 3000px → 2000px 확인) · 크게 보기, 준비물, 경비·정산 + 하루가계부로 보내기 (V12)
5. [x] 오프라인 보기 (sw.js haru-v4 + Cache Storage), 오프라인 띠·보기 전용 — 브라우저 오프라인 흉내로 확인
6. [x] 홈 카드, 하루한판 달력 띠·상단 링크, 휴대폰 폭(390px) 확인
   - 테스트: `TripTest` 11, `SettlementTest` 5 → 서버 전체 87. 로컬 브라우저로 만들기·장소·끌기·티켓(사진+PDF)·준비물·경비·크게 보기·오프라인·홈·달력 확인 (2026-11-28)
7. [ ] 푸시·배포는 사용자 요청 시 (배포는 GitHub Actions 에서 사용자가 승인). 운영 DB 에 V11·V12 가 적용된다
   - 배포 뒤 확인: 휴대폰(아이폰 Safari)에서 카메라로 티켓 찍기·HEIC 가 JPEG 로 바뀌어 올라가는지, PDF 새 탭 열기, 홈 화면 앱 오프라인
8. [ ] (2차) Google 지도 넣기 — 사용자에게 API 키 만드는 방법 안내(6절, 할당량 상한 포함) → `local.env`·VM `/etc/haruhanpan.env` → 지도(핀·동선) + Places 자동완성
