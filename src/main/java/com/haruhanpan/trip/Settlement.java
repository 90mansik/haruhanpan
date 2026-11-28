package com.haruhanpan.trip;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Currency;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.TreeSet;

/**
 * 경비 정산 (순수 함수). 통화마다 따로 정산한다 — 엔으로 쓴 돈은 엔으로 주고받는 게 자연스럽고 환율이 없어도 된다.
 * <ul>
 *   <li>나누기: 금액 ÷ 나눌 사람 수. 나머지(최소 단위)는 id 순으로 앞사람부터 1씩 더 낸다</li>
 *   <li>송금: 가장 많이 받을 사람과 가장 많이 낼 사람을 차례로 짝짓는다 (사람 수 − 1 번 이하)</li>
 *   <li>원화 합계: 경비 환율 → (원화면 1) → 여행 기본 통화면 여행 환율. 셋 다 없으면 합계에서 빼고 unconverted 로 센다</li>
 * </ul>
 */
final class Settlement {

	private Settlement() {
	}

	/**
	 * @param expenses 경비 행 (paidBy, splitWith, amount, currency, rateToKrw)
	 * @param members  나눌 사람이 비어 있을 때 나누는 사람들 (공간 멤버 id)
	 * @return {byCurrency: [{currency, total, paid, share, transfers: [{from, to, amount}]}], totalKrw, unconverted}
	 */
	static Map<String, Object> compute(List<Map<String, Object>> expenses, List<String> members, String tripCurrency,
			Double tripRate) {
		Map<String, Map<String, long[]>> byCurrency = new TreeMap<>(); // 통화 → 사람 → [낸 돈, 몫]
		Map<String, Long> totals = new TreeMap<>();
		BigDecimal krw = BigDecimal.ZERO;
		int unconverted = 0;
		for (Map<String, Object> e : expenses) {
			String currency = (String) e.get("currency");
			long amount = (Long) e.get("amount");
			String payer = (String) e.get("paidBy");
			@SuppressWarnings("unchecked")
			List<String> split = (List<String>) e.get("splitWith");
			List<String> people = people(split, members, payer);
			Map<String, long[]> sums = byCurrency.computeIfAbsent(currency, k -> new TreeMap<>());
			sums.computeIfAbsent(payer, k -> new long[2])[0] += amount;
			long each = amount / people.size();
			long rest = amount % people.size();
			for (int i = 0; i < people.size(); i++) {
				sums.computeIfAbsent(people.get(i), k -> new long[2])[1] += each + (i < rest ? 1 : 0);
			}
			totals.merge(currency, amount, Long::sum);

			BigDecimal rate = rate(currency, (Double) e.get("rateToKrw"), tripCurrency, tripRate);
			if (rate == null) {
				unconverted++;
			} else {
				krw = krw.add(BigDecimal.valueOf(amount).movePointLeft(digits(currency)).multiply(rate));
			}
		}
		List<Map<String, Object>> result = new ArrayList<>();
		byCurrency.forEach((currency, sums) -> {
			Map<String, Long> paid = new LinkedHashMap<>();
			Map<String, Long> share = new LinkedHashMap<>();
			Map<String, Long> balance = new LinkedHashMap<>();
			sums.forEach((who, v) -> {
				paid.put(who, v[0]);
				share.put(who, v[1]);
				balance.put(who, v[0] - v[1]);
			});
			Map<String, Object> c = new LinkedHashMap<>();
			c.put("currency", currency);
			c.put("total", totals.get(currency));
			c.put("paid", paid);
			c.put("share", share);
			c.put("transfers", transfers(balance));
			result.add(c);
		});
		Map<String, Object> s = new LinkedHashMap<>();
		s.put("byCurrency", result);
		s.put("totalKrw", krw.setScale(0, RoundingMode.HALF_UP).longValue());
		s.put("unconverted", unconverted);
		return s;
	}

	/** 나누는 사람들 (id 순). 나눌 사람이 비면 멤버 모두, 멤버도 없으면 낸 사람 */
	static List<String> people(List<String> split, List<String> members, String payer) {
		List<String> people = new ArrayList<>(new TreeSet<>(split.isEmpty() ? members : split));
		return people.isEmpty() ? List.of(payer) : people;
	}

	/** who 의 몫 (나누는 사람이 아니면 0). 나머지는 id 순 앞사람부터 1씩 */
	static long shareOf(long amount, List<String> people, String who) {
		int i = people.indexOf(who);
		if (i < 0) {
			return 0;
		}
		return amount / people.size() + (i < amount % people.size() ? 1 : 0);
	}

	/** 최소 단위 금액 × 환율 → 원 (반올림) */
	static long toKrw(long amount, String currency, BigDecimal rate) {
		return BigDecimal.valueOf(amount).movePointLeft(digits(currency)).multiply(rate).setScale(0, RoundingMode.HALF_UP).longValue();
	}

	/** balance: 사람 → 받을 돈(+)/낼 돈(−). 합은 0 이어야 한다 */
	static List<Map<String, Object>> transfers(Map<String, Long> balance) {
		Map<String, Long> left = new TreeMap<>(balance);
		List<Map<String, Object>> out = new ArrayList<>();
		while (true) {
			var creditor = left.entrySet().stream().filter(e -> e.getValue() > 0)
				.max(Comparator.comparingLong(Map.Entry<String, Long>::getValue)).orElse(null);
			var debtor = left.entrySet().stream().filter(e -> e.getValue() < 0)
				.min(Comparator.comparingLong(Map.Entry<String, Long>::getValue)).orElse(null);
			if (creditor == null || debtor == null) {
				return out;
			}
			long amount = Math.min(creditor.getValue(), -debtor.getValue());
			Map<String, Object> t = new LinkedHashMap<>();
			t.put("from", debtor.getKey());
			t.put("to", creditor.getKey());
			t.put("amount", amount);
			out.add(t);
			left.put(creditor.getKey(), creditor.getValue() - amount);
			left.put(debtor.getKey(), debtor.getValue() + amount);
		}
	}

	/** 그 통화 1단위가 몇 원인지. 모르면 null */
	static BigDecimal rate(String currency, Double expenseRate, String tripCurrency, Double tripRate) {
		if (expenseRate != null && expenseRate > 0) {
			return BigDecimal.valueOf(expenseRate);
		}
		if ("KRW".equals(currency)) {
			return BigDecimal.ONE;
		}
		if (currency.equals(tripCurrency) && tripRate != null && tripRate > 0) {
			return BigDecimal.valueOf(tripRate);
		}
		return null;
	}

	/** 최소 단위 자릿수 (엔·원 0, 달러 2) */
	static int digits(String currency) {
		return Math.max(0, Currency.getInstance(currency).getDefaultFractionDigits());
	}
}
