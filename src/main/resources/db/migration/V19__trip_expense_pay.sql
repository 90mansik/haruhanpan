-- 하루여행 경비의 결제 수단: cash(현금) · card(카드), 비우면 안 정함 (예전 경비)
ALTER TABLE trip_expenses ADD (pay VARCHAR2(10));
