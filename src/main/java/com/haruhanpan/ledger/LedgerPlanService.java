package com.haruhanpan.ledger;

import com.haruhanpan.account.AppUser;
import com.haruhanpan.common.Ids;
import com.haruhanpan.ledger.LedgerPlanRepository.Category;
import com.haruhanpan.ledger.LedgerPlanRepository.PlanItem;
import com.haruhanpan.space.Role;
import com.haruhanpan.space.SpaceService;
import java.time.Instant;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 가계부 계획: 해마다 월 예산(month)·1년 목표(year) 항목과 메모.
 *
 * <p>실제 금액은 내역에서 계산한다. 내역 하나는 가장 잘 맞는 항목 하나에만 들어간다 ({@link #match}):
 * 소분류가 맞는 항목 → 대분류가 맞는 항목 → 분류를 정하지 않은 항목(나머지 전부). 같으면 사람까지 맞는 쪽, 그다음 앞에 있는 쪽.
 * 그래서 "용돈"과 "생활비(나머지)"를 같이 둬도 두 번 세지 않는다. 맞는 항목이 없으면 계획에 없는 금액(unplanned)이다.
 */
@Service
public class LedgerPlanService {

	private static final int MAX_ITEMS = 100;
	private static final int MAX_NOTES = 30;
	private static final int NOTE_MAX = 20_000;

	private final LedgerPlanRepository plans;
	private final LedgerRepository ledger;
	private final LedgerService service;
	private final SpaceService spaces;

	public LedgerPlanService(LedgerPlanRepository plans, LedgerRepository ledger, LedgerService service, SpaceService spaces) {
		this.plans = plans;
		this.ledger = ledger;
		this.service = service;
		this.spaces = spaces;
	}

	/** 그 달이 들어 있는 해의 계획. 항목마다 spent(그 달)·yearSpent(그 해) */
	@Transactional(readOnly = true)
	public Map<String, Object> plan(AppUser me, String spaceId, String month) {
		spaces.require(me, spaceId, Role.VIEWER);
		YearMonth ym = LedgerService.parseMonth(month);
		int year = checkYear(ym.getYear());
		Map<String, Object> settings = service.settingsOf(spaceId);
		int startDay = (Integer) settings.get("monthStartDay");
		LocalDate[] period = LedgerService.period(ym, startDay);
		String from = period[0].toString();
		String to = period[1].toString();
		List<Map<String, Object>> entries = ledger.entries(spaceId,
				LedgerService.period(YearMonth.of(year, 1), startDay)[0].toString(),
				LedgerService.period(YearMonth.of(year, 12), startDay)[1].toString());

		List<PlanItem> items = plans.items(spaceId, year);
		Map<String, long[]> sums = new HashMap<>(); // 항목 id → [그 달, 그 해]
		Map<String, Long> unplanned = new LinkedHashMap<>();
		Map<String, Long> actual = new LinkedHashMap<>();
		for (String kind : LedgerService.CATEGORY_KINDS) {
			unplanned.put(kind, 0L);
			actual.put(kind, 0L);
		}
		for (Map<String, Object> e : entries) {
			long amount = (Long) e.get("amount");
			String date = (String) e.get("date");
			boolean inMonth = date.compareTo(from) >= 0 && date.compareTo(to) <= 0;
			String kind = categoryKind((String) e.get("kind"));
			PlanItem item = match(items, kind, (String) e.get("major"), (String) e.get("minor"), (String) e.get("personId"));
			if (item != null) {
				long[] sum = sums.computeIfAbsent(item.id(), k -> new long[2]);
				sum[0] += inMonth ? amount : 0;
				sum[1] += amount;
			} else if (inMonth) {
				unplanned.merge(kind, amount, Long::sum);
			}
			if (inMonth) {
				actual.merge(kind, amount, Long::sum);
			}
		}

		Map<String, Object> data = new LinkedHashMap<>();
		data.put("month", ym.toString());
		data.put("year", year);
		data.put("from", from);
		data.put("to", to);
		data.put("years", plans.years(spaceId));
		data.put("settings", settings);
		data.put("categories", service.categoriesOf(spaceId));
		data.put("items", items.stream().map(i -> {
			long[] sum = sums.getOrDefault(i.id(), new long[2]);
			Map<String, Object> m = toApi(i);
			m.put("spent", sum[0]);
			m.put("yearSpent", sum[1]);
			return m;
		}).toList());
		data.put("actual", actual);
		data.put("unplanned", unplanned);
		data.put("notes", plans.notes(spaceId, year));
		return data;
	}

	/** 내역이 들어갈 항목. 없으면 null */
	static PlanItem match(List<PlanItem> items, String kind, String major, String minor, String personId) {
		PlanItem best = null;
		int bestScore = -1;
		for (PlanItem i : items) {
			if (!i.kind().equals(kind) || (!i.personId().isEmpty() && !i.personId().equals(personId))) {
				continue;
			}
			int score = i.categories().isEmpty() ? 0 : -1;
			for (Category c : i.categories()) {
				if (c.major().equals(major) && (c.minor().isEmpty() || c.minor().equals(minor))) {
					score = Math.max(score, c.minor().isEmpty() ? 2 : 4);
				}
			}
			if (score < 0) {
				continue;
			}
			score += i.personId().isEmpty() ? 0 : 1;
			if (score > bestScore) {
				best = i;
				bestScore = score;
			}
		}
		return best;
	}

	/** @return 저장 후 버전 */
	@Transactional
	public long saveItem(AppUser me, String spaceId, String id, Map<String, Object> body) {
		spaces.require(me, spaceId, Role.EDITOR);
		LedgerService.requireId(id);
		int year = year(body);
		PlanItem item = toItem(id, body, service.memberIds(spaceId), number(body.get("sort")));
		List<PlanItem> now = plans.items(spaceId, year);
		if (now.size() >= MAX_ITEMS && now.stream().noneMatch(i -> i.id().equals(id))) {
			throw new IllegalArgumentException("계획 항목은 한 해에 " + MAX_ITEMS + "개까지");
		}
		return plans.upsertItem(spaceId, me.id(), id, year, item, expected(body), Instant.now().toString());
	}

	@Transactional
	public boolean deleteItem(AppUser me, String spaceId, String id) {
		spaces.require(me, spaceId, Role.EDITOR);
		LedgerService.requireId(id);
		return plans.deleteItem(spaceId, id);
	}

	/** @return 저장 후 버전 */
	@Transactional
	public long saveNote(AppUser me, String spaceId, String id, Map<String, Object> body) {
		spaces.require(me, spaceId, Role.EDITOR);
		LedgerService.requireId(id);
		int year = year(body);
		List<Map<String, Object>> now = plans.notes(spaceId, year);
		if (now.size() >= MAX_NOTES && now.stream().noneMatch(n -> id.equals(n.get("id")))) {
			throw new IllegalArgumentException("계획 메모는 한 해에 " + MAX_NOTES + "개까지");
		}
		return plans.upsertNote(spaceId, me.id(), id, year, noteType(body), title(body), noteBody(body),
				number(body.get("sort")), expected(body), Instant.now().toString());
	}

	@Transactional
	public boolean deleteNote(AppUser me, String spaceId, String id) {
		spaces.require(me, spaceId, Role.EDITOR);
		LedgerService.requireId(id);
		return plans.deleteNote(spaceId, id);
	}

	/** from 해의 계획을 to 해로 복사한다. to 해에 계획이 있으면 바꾸지 않고 거절. 나간 멤버의 항목은 "모두"로, 할 일은 안 한 상태로 */
	@Transactional
	public void copyYear(AppUser me, String spaceId, int from, int to) {
		spaces.require(me, spaceId, Role.EDITOR);
		checkYear(to);
		List<Integer> years = plans.years(spaceId);
		if (years.contains(to)) {
			throw new IllegalArgumentException(to + "년 계획이 이미 있습니다");
		}
		if (!years.contains(from)) {
			throw new IllegalArgumentException(from + "년 계획이 없습니다");
		}
		Set<String> members = service.memberIds(spaceId);
		String now = Instant.now().toString();
		for (PlanItem i : plans.items(spaceId, from)) {
			PlanItem copy = new PlanItem(Ids.newId("lp"), i.span(), i.kind(), i.name(), i.categories(),
					members.contains(i.personId()) ? i.personId() : "", i.amount(), i.memo(), i.sort(), 0);
			plans.upsertItem(spaceId, me.id(), copy.id(), to, copy, null, now);
		}
		for (Map<String, Object> n : plans.notes(spaceId, from)) {
			String body = (String) n.get("body");
			plans.upsertNote(spaceId, me.id(), Ids.newId("ln"), to, (String) n.get("type"), (String) n.get("title"),
					"todo".equals(n.get("type")) ? body.replaceAll("(?m)^\\[x\\]", "[ ]") : body, (Integer) n.get("sort"), null, now);
		}
	}

	// ───────── 입력 검사 ─────────

	private static PlanItem toItem(String id, Map<String, Object> body, Set<String> members, int sort) {
		String span = LedgerService.text(body.get("span"));
		if (!Set.of("month", "year").contains(span)) {
			throw new IllegalArgumentException("기간은 매달·1년 중 하나");
		}
		String kind = LedgerService.text(body.get("kind"));
		if (!LedgerService.CATEGORY_KINDS.contains(kind)) {
			throw new IllegalArgumentException("구분은 수입·저축·지출 중 하나");
		}
		String name = LedgerService.text(body.get("name"));
		if (name.isEmpty() || name.length() > 100) {
			throw new IllegalArgumentException("이름은 1~100자");
		}
		String person = LedgerService.text(body.get("personId"));
		if (!person.isEmpty() && !members.contains(person)) {
			throw new IllegalArgumentException("이 공간의 멤버가 아닙니다");
		}
		List<Category> categories = new ArrayList<>();
		for (Map<String, Object> c : maps(body.get("categories"))) {
			Category category = new Category(LedgerService.name(c.get("major"), "대분류"),
					LedgerService.optional(c.get("minor"), "소분류", LedgerService.NAME_MAX));
			if (!categories.contains(category)) {
				categories.add(category);
			}
		}
		if (categories.stream().mapToInt(c -> c.major().length() + c.minor().length() + 2).sum() > 2000) {
			throw new IllegalArgumentException("분류가 너무 많습니다: " + name);
		}
		return new PlanItem(id, span, kind, name, categories, person, LedgerService.amount(body.get("amount")),
				LedgerService.optional(body.get("memo"), "설명", 300), sort, 0);
	}

	private static String title(Map<String, Object> body) {
		String title = LedgerService.text(body.get("title"));
		if (title.isEmpty() || title.length() > 100) {
			throw new IllegalArgumentException("메모 제목은 1~100자");
		}
		return title;
	}

	private static String noteBody(Map<String, Object> body) {
		// 표는 앞의 빈 칸(탭)도 뜻이 있으므로 앞뒤를 자르지 않는다
		String text = body.get("body") == null ? "" : body.get("body").toString();
		if (text.length() > NOTE_MAX) {
			throw new IllegalArgumentException("메모는 " + NOTE_MAX + "자까지");
		}
		return text;
	}

	private static String noteType(Map<String, Object> body) {
		String type = LedgerService.text(body.get("type"));
		if (!Set.of("todo", "table", "text").contains(type)) {
			throw new IllegalArgumentException("메모 종류는 할 일·표·글 중 하나");
		}
		return type;
	}

	private static int year(Map<String, Object> body) {
		return checkYear(number(body.get("year")));
	}

	private static int checkYear(int year) {
		if (year < 2000 || year > 2100) {
			throw new IllegalArgumentException("연도는 2000~2100");
		}
		return year;
	}

	private static int number(Object value) {
		return value instanceof Number n ? n.intValue() : 0;
	}

	private static Long expected(Map<String, Object> body) {
		return body.get("version") instanceof Number n && n.longValue() > 0 ? n.longValue() : null;
	}

	@SuppressWarnings("unchecked")
	private static List<Map<String, Object>> maps(Object value) {
		return value instanceof List<?> list
				? list.stream().filter(Map.class::isInstance).map(o -> (Map<String, Object>) o).toList() : List.of();
	}

	private static String categoryKind(String entryKind) {
		return "fixed".equals(entryKind) || "variable".equals(entryKind) ? "expense" : entryKind;
	}

	static Map<String, Object> toApi(PlanItem i) {
		Map<String, Object> m = new LinkedHashMap<>();
		m.put("id", i.id());
		m.put("span", i.span());
		m.put("kind", i.kind());
		m.put("name", i.name());
		m.put("categories", i.categories());
		m.put("personId", i.personId());
		m.put("amount", i.amount());
		m.put("memo", i.memo());
		m.put("sort", i.sort());
		m.put("version", i.version());
		return m;
	}
}
