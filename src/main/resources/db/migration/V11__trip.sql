-- 하루여행: 여행 · 일정 장소 · 티켓 · 준비물 · 경비. 여행은 공간(개인/팀)에 속하고 권한은 공간 규칙을 따른다.
-- 하위 표에도 space_id 를 두어 모든 쿼리를 공간으로 묶는다 (가계부·하루한판과 같은 방식).
-- 일차(day_no)는 1부터. 여행 기간을 줄이면 넘치는 일차의 항목은 마지막 일차로 옮긴다 (TripService).

CREATE TABLE trips (
  id           VARCHAR2(64) PRIMARY KEY,
  space_id     VARCHAR2(64) NOT NULL,
  title        VARCHAR2(100 CHAR) NOT NULL,
  destination  VARCHAR2(100 CHAR),
  start_date   VARCHAR2(10) NOT NULL,
  end_date     VARCHAR2(10) NOT NULL,
  timezone     VARCHAR2(50),
  currency     VARCHAR2(3) DEFAULT 'KRW' NOT NULL,
  rate_to_krw  NUMBER,
  memo         VARCHAR2(1000 CHAR),
  created_by   VARCHAR2(64),
  updated_by   VARCHAR2(64),
  created_at   VARCHAR2(40),
  updated_at   VARCHAR2(40),
  version      NUMBER DEFAULT 1 NOT NULL,
  CONSTRAINT ck_trips_dates CHECK (end_date >= start_date)
);
CREATE INDEX ix_trips_space ON trips (space_id, start_date);

-- 일정 장소. place_id·lat·lng 는 2차(지도 넣기)에서 채운다 — 1차는 비워 둔다
CREATE TABLE trip_places (
  id            VARCHAR2(64) PRIMARY KEY,
  trip_id       VARCHAR2(64) NOT NULL,
  space_id      VARCHAR2(64) NOT NULL,
  day_no        NUMBER(3) NOT NULL,
  sort_no       NUMBER DEFAULT 0,
  start_time    VARCHAR2(5),
  name          VARCHAR2(200 CHAR) NOT NULL,
  category      VARCHAR2(10),
  memo          VARCHAR2(1000 CHAR),
  address       VARCHAR2(300 CHAR),
  place_id      VARCHAR2(300),
  lat           NUMBER,
  lng           NUMBER,
  move_mode     VARCHAR2(10),
  move_minutes  NUMBER(4),
  move_memo     VARCHAR2(200 CHAR),
  created_by    VARCHAR2(64),
  updated_by    VARCHAR2(64),
  created_at    VARCHAR2(40),
  updated_at    VARCHAR2(40),
  version       NUMBER DEFAULT 1 NOT NULL,
  CONSTRAINT ck_trip_places_day CHECK (day_no >= 1)
);
CREATE INDEX ix_trip_places_trip ON trip_places (trip_id, day_no, sort_no);

-- 티켓. 파일은 위키 첨부(wiki_files)에 올리고 여기에는 id 만 줄바꿈으로 이어 붙여 둔다 (한 티켓에 여러 장)
CREATE TABLE trip_tickets (
  id          VARCHAR2(64) PRIMARY KEY,
  trip_id     VARCHAR2(64) NOT NULL,
  space_id    VARCHAR2(64) NOT NULL,
  file_ids    VARCHAR2(1000) NOT NULL,
  category    VARCHAR2(10),
  title       VARCHAR2(200 CHAR) NOT NULL,
  memo        VARCHAR2(1000 CHAR),
  day_no      NUMBER(3),
  place_ref   VARCHAR2(64),
  sort_no     NUMBER DEFAULT 0,
  created_by  VARCHAR2(64),
  updated_by  VARCHAR2(64),
  created_at  VARCHAR2(40),
  updated_at  VARCHAR2(40),
  version     NUMBER DEFAULT 1 NOT NULL
);
CREATE INDEX ix_trip_tickets_trip ON trip_tickets (trip_id);

-- 준비물
CREATE TABLE trip_checks (
  id           VARCHAR2(64) PRIMARY KEY,
  trip_id      VARCHAR2(64) NOT NULL,
  space_id     VARCHAR2(64) NOT NULL,
  title        VARCHAR2(200 CHAR) NOT NULL,
  assignee_id  VARCHAR2(64),
  done         NUMBER(1) DEFAULT 0 NOT NULL,
  sort_no      NUMBER DEFAULT 0,
  created_by   VARCHAR2(64),
  updated_by   VARCHAR2(64),
  created_at   VARCHAR2(40),
  updated_at   VARCHAR2(40),
  version      NUMBER DEFAULT 1 NOT NULL
);
CREATE INDEX ix_trip_checks_trip ON trip_checks (trip_id);

-- 경비. amount 는 그 통화의 최소 단위 정수 (엔 = 1엔, 달러 = 1센트). rate_to_krw 는 그 통화 1단위가 몇 원인지 (100엔 = 905원 → 9.05)
-- split_with 는 나눌 사람 id 를 줄바꿈으로 이어 붙인다. 비어 있으면 공간 멤버 모두
CREATE TABLE trip_expenses (
  id           VARCHAR2(64) PRIMARY KEY,
  trip_id      VARCHAR2(64) NOT NULL,
  space_id     VARCHAR2(64) NOT NULL,
  day_no       NUMBER(3),
  title        VARCHAR2(200 CHAR) NOT NULL,
  category     VARCHAR2(10),
  amount       NUMBER(15) NOT NULL,
  currency     VARCHAR2(3) NOT NULL,
  rate_to_krw  NUMBER,
  paid_by      VARCHAR2(64),
  split_with   VARCHAR2(1000),
  ticket_ref   VARCHAR2(64),
  created_by   VARCHAR2(64),
  updated_by   VARCHAR2(64),
  created_at   VARCHAR2(40),
  updated_at   VARCHAR2(40),
  version      NUMBER DEFAULT 1 NOT NULL,
  CONSTRAINT ck_trip_expenses_amount CHECK (amount > 0)
);
CREATE INDEX ix_trip_expenses_trip ON trip_expenses (trip_id);
