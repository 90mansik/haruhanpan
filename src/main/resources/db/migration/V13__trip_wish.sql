-- 하루여행 "가고 싶은 곳": 일차가 없는 장소(day_no NULL)는 아직 날을 정하지 않은 후보. 그날 골라 일차를 붙인다.
-- area: 도시 (그날 묵는 숙소의 도시와 같은 후보를 먼저 보여 줌), must: 꼭 가기 ⭐
ALTER TABLE trip_places MODIFY (day_no NULL);
ALTER TABLE trip_places ADD (area VARCHAR2(50 CHAR), must NUMBER(1) DEFAULT 0 NOT NULL);
