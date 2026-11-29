-- 하루여행 메모 탭: 여행에 딸린 메모 (비상 연락처·현지 말·여행 기록 …). 여행 응답에 같이 실려 오프라인 저장에도 들어간다
CREATE TABLE trip_notes (
  id          VARCHAR2(64) PRIMARY KEY,
  trip_id     VARCHAR2(64) NOT NULL,
  space_id    VARCHAR2(64) NOT NULL,
  title       VARCHAR2(200 CHAR) NOT NULL,
  body        CLOB,
  pinned      NUMBER(1) DEFAULT 0 NOT NULL,
  sort_no     NUMBER DEFAULT 0,
  created_by  VARCHAR2(64),
  updated_by  VARCHAR2(64),
  created_at  VARCHAR2(40),
  updated_at  VARCHAR2(40),
  version     NUMBER DEFAULT 1 NOT NULL
);
CREATE INDEX ix_trip_notes_trip ON trip_notes (trip_id);
