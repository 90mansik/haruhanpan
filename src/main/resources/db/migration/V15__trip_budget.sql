-- 하루여행 일정의 예상 금액(계획) + 경비 ↔ 일정 연결 (일정에서 바로 쓴 경비)
-- budget: 통화 최소 단위 정수(경비 amount 와 같음), budget_currency: 비우면 여행 통화. 예상 금액은 정산·가계부에 들어가지 않는다
ALTER TABLE trip_places ADD (budget NUMBER(15), budget_currency VARCHAR2(3));
ALTER TABLE trip_expenses ADD (place_ref VARCHAR2(64));
