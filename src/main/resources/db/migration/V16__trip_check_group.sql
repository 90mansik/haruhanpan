-- 하루여행 체크리스트를 목록별로 (예약할 것 · 준비물 · 쇼핑 리스트 …). 비어 있으면 '준비물'
ALTER TABLE trip_checks ADD (grp VARCHAR2(30 CHAR));
