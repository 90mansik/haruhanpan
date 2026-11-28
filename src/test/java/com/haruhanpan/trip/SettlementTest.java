package com.haruhanpan.trip;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** 경비 정산 계산 (DB 없이) */
class SettlementTest {

	private static Map<String, Object> expense(String payer, long amount, String currency, Double rate, String... split) {
		Map<String, Object> e = new HashMap<>();
		e.put("paidBy", payer);
		e.put("amount", amount);
		e.put("currency", currency);
		e.put("rateToKrw", rate);
		e.put("splitWith", List.of(split));
		return e;
	}

	@SuppressWarnings("unchecked")
	private static Map<String, Object> currency(Map<String, Object> s, String code) {
		return ((List<Map<String, Object>>) s.get("byCurrency")).stream()
			.filter(c -> code.equals(c.get("currency"))).findFirst().orElseThrow();
	}

	@Test
	void 둘이_나누면_덜_낸_사람이_차액의_절반을_보낸다() {
		var s = Settlement.compute(List.of(
				expense("chul", 20000, "JPY", null),
				expense("young", 7000, "JPY", null)), List.of("chul", "young"), "JPY", 9.05);
		Map<String, Object> jpy = currency(s, "JPY");
		assertThat(jpy.get("total")).isEqualTo(27000L);
		assertThat(jpy.get("transfers")).isEqualTo(List.of(Map.of("from", "young", "to", "chul", "amount", 6500L)));
		assertThat(s.get("totalKrw")).isEqualTo(244350L); // 27000 × 9.05
		assertThat(s.get("unconverted")).isEqualTo(0);
	}

	@Test
	void 나머지는_id_순으로_앞사람이_더_낸다() {
		var s = Settlement.compute(List.of(expense("a", 100, "KRW", null, "c", "b", "a")), List.of(), "KRW", null);
		Map<String, Object> krw = currency(s, "KRW");
		assertThat(krw.get("share")).isEqualTo(Map.of("a", 34L, "b", 33L, "c", 33L));
		assertThat(krw.get("transfers")).asInstanceOf(org.assertj.core.api.InstanceOfAssertFactories.LIST)
			.containsExactlyInAnyOrder(Map.of("from", "b", "to", "a", "amount", 33L), Map.of("from", "c", "to", "a", "amount", 33L));
	}

	@Test
	void 통화마다_따로_정산하고_환율을_모르면_원화_합계에서_뺀다() {
		var s = Settlement.compute(List.of(
				expense("a", 300000, "KRW", null),
				expense("b", 5000, "JPY", null),       // 여행 환율 9.05
				expense("b", 1000, "USD", null),       // $10.00, 환율 없음
				expense("a", 250, "USD", 1400.0)),     // $2.50 × 1400
				List.of("a", "b"), "JPY", 9.05);
		assertThat(currency(s, "KRW").get("transfers")).isEqualTo(List.of(Map.of("from", "b", "to", "a", "amount", 150000L)));
		assertThat(currency(s, "JPY").get("transfers")).isEqualTo(List.of(Map.of("from", "a", "to", "b", "amount", 2500L)));
		assertThat(currency(s, "USD").get("transfers")).isEqualTo(List.of(Map.of("from", "a", "to", "b", "amount", 375L)));
		assertThat(s.get("totalKrw")).isEqualTo(300000L + 45250L + 3500L);
		assertThat(s.get("unconverted")).isEqualTo(1);
	}

	@Test
	void 송금은_사람_수_빼기_1번_이하() {
		Map<String, Long> balance = new LinkedHashMap<>();
		balance.put("a", 9000L);
		balance.put("b", -4000L);
		balance.put("c", -3000L);
		balance.put("d", -2000L);
		balance.put("e", 0L);
		var t = Settlement.transfers(balance);
		assertThat(t).hasSize(3);
		assertThat(t.stream().mapToLong(m -> (Long) m.get("amount")).sum()).isEqualTo(9000L);
		assertThat(t).allMatch(m -> "a".equals(m.get("to")));
	}

	@Test
	void 일수와_최소_단위_자릿수() {
		assertThat(TripService.days("2026-12-18", "2026-12-21")).isEqualTo(4);
		assertThat(TripService.days("2026-12-31", "2027-01-01")).isEqualTo(2);
		assertThat(Settlement.digits("JPY")).isZero();
		assertThat(Settlement.digits("KRW")).isZero();
		assertThat(Settlement.digits("USD")).isEqualTo(2);
	}
}
