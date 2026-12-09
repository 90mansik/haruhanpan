-- 하루여행 "갔어요": 계획한 장소 중 실제로 간 곳 표시 (일정 화면의 "간 곳만" 보기). visited_at 은 표시한 시각(ISO)
ALTER TABLE trip_places ADD (visited NUMBER(1) DEFAULT 0 NOT NULL, visited_at VARCHAR2(40));
