-- 하루가계부 계획: 해마다 월 예산(month)·1년 목표(year) 항목과 메모. 실제 금액은 ledger_entries 에서 계산한다

-- categories: 이 항목에 들어가는 분류. 한 줄에 "대분류<탭>소분류" (소분류가 없으면 대분류 전체).
-- 비어 있으면 같은 구분에서 다른 항목에 안 들어간 나머지 전부
CREATE TABLE ledger_plan_items (
  id          VARCHAR2(64) PRIMARY KEY,
  space_id    VARCHAR2(64) NOT NULL,
  plan_year   NUMBER(4) NOT NULL,
  span        VARCHAR2(10) NOT NULL,
  kind        VARCHAR2(10) NOT NULL,
  name        VARCHAR2(100 CHAR) NOT NULL,
  categories  VARCHAR2(2000 CHAR),
  person_id   VARCHAR2(64),
  amount      NUMBER(15) NOT NULL,
  memo        VARCHAR2(300 CHAR),
  sort_no     NUMBER DEFAULT 0,
  updated_by  VARCHAR2(64),
  updated_at  VARCHAR2(40),
  version     NUMBER DEFAULT 1 NOT NULL,
  CONSTRAINT ck_ledger_plan_items_span CHECK (span IN ('month', 'year')),
  CONSTRAINT ck_ledger_plan_items_kind CHECK (kind IN ('income', 'saving', 'expense')),
  CONSTRAINT ck_ledger_plan_items_amount CHECK (amount > 0)
);
CREATE INDEX ix_ledger_plan_items_space ON ledger_plan_items (space_id, plan_year);

-- body: note_type 이 todo 면 한 줄에 "[ ] 할 일"·"[x] 한 일", table 이면 한 줄에 한 행(칸은 탭으로 구분, 첫 줄은 제목 줄), text 면 글 그대로
CREATE TABLE ledger_plan_notes (
  id          VARCHAR2(64) PRIMARY KEY,
  space_id    VARCHAR2(64) NOT NULL,
  plan_year   NUMBER(4) NOT NULL,
  note_type   VARCHAR2(10) NOT NULL,
  title       VARCHAR2(100 CHAR) NOT NULL,
  body        CLOB,
  sort_no     NUMBER DEFAULT 0,
  updated_by  VARCHAR2(64),
  updated_at  VARCHAR2(40),
  version     NUMBER DEFAULT 1 NOT NULL,
  CONSTRAINT ck_ledger_plan_notes_type CHECK (note_type IN ('todo', 'table', 'text'))
);
CREATE INDEX ix_ledger_plan_notes_space ON ledger_plan_notes (space_id, plan_year);
