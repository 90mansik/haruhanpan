-- 하루여행 경비를 하루가계부로 보낸 기록: 보낸 가계부 내역 id (다시 보내지 않도록, 화면에 "보냄" 표시)
ALTER TABLE trip_expenses ADD (ledger_ref VARCHAR2(64));
