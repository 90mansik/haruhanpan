package com.haruhanpan.trip;

import com.haruhanpan.account.AppUser;
import com.haruhanpan.common.ApiErrors.Forbidden;
import com.haruhanpan.common.ApiErrors.NotFound;
import com.haruhanpan.common.Ids;
import com.haruhanpan.ledger.LedgerService;
import com.haruhanpan.space.Role;
import com.haruhanpan.space.SpaceService;
import com.haruhanpan.trip.TripRepository.Trip;
import com.haruhanpan.wiki.WikiFiles;
import java.math.BigDecimal;
import java.time.DateTimeException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeParseException;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Currency;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 하루여행. 여행은 공간에 속하고 권한은 공간 규칙을 따른다 (가계부와 달리 따로 허락받을 필요 없음).
 * <ul>
 *   <li>보기(viewer): 조회</li>
 *   <li>편집(editor): 여행·장소·티켓·준비물·경비 추가·수정·삭제</li>
 * </ul>
 * 여행 하나는 GET 한 번에 전부 받는다 (오프라인 저장도 이 응답을 그대로 쓴다).
 */
@Service
public class TripService {

	private static final Pattern ID = Pattern.compile("^[A-Za-z0-9_-]{1,64}$");
	private static final Pattern TIME = Pattern.compile("^([01]\\d|2[0-3]):[0-5]\\d$");
	private static final Pattern CURRENCY = Pattern.compile("^[A-Z]{3}$");
	static final int MAX_DAYS = 60;
	private static final int MAX_FILES = 10;
	private static final int MAX_NOTE = 20000;
	private static final long MAX_AMOUNT = 999_999_999_999L;
	private static final Set<String> PLACE_CATEGORIES = Set.of("sight", "food", "shop", "stay", "move", "etc");
	private static final Set<String> MOVE_MODES = Set.of("walk", "transit", "car", "taxi", "flight", "etc");
	private static final Set<String> TICKET_CATEGORIES = Set.of("flight", "stay", "transit", "entry", "etc");
	private static final Set<String> EXPENSE_CATEGORIES = Set.of("food", "transit", "stay", "sight", "shop", "etc");
	private static final Set<String> PAY_METHODS = Set.of("cash", "card");

	private final TripRepository trips;
	private final SpaceService spaces;
	private final WikiFiles files;
	private final LedgerService ledger;

	public TripService(TripRepository trips, SpaceService spaces, WikiFiles files, LedgerService ledger) {
		this.trips = trips;
		this.spaces = spaces;
		this.files = files;
		this.ledger = ledger;
	}

	/** 하루여행 화면을 열 때: 나, 내 공간과 멤버, 내 공간들의 여행 목록 */
	@Transactional(readOnly = true)
	public Map<String, Object> meta(AppUser me) {
		List<Map<String, Object>> mySpaces = spaces.spacesOf(me);
		List<String> ids = mySpaces.stream().map(s -> (String) s.get("id")).toList();
		var members = spaces.membersOf(ids);
		mySpaces.forEach(s -> s.put("members", members.getOrDefault((String) s.get("id"), List.of())));
		Map<String, Object> data = new LinkedHashMap<>();
		data.put("me", me.toPublic());
		data.put("spaces", mySpaces);
		data.put("trips", trips.trips(ids));
		return data;
	}

	/** 여행 하나 전부: {trip, places, tickets, checks, expenses, settlement} */
	@Transactional(readOnly = true)
	public Map<String, Object> trip(AppUser me, String spaceId, String tripId) {
		spaces.require(me, spaceId, Role.VIEWER);
		Map<String, Object> trip = requireTrip(spaceId, tripId);
		Map<String, Object> data = new LinkedHashMap<>();
		data.put("trip", trip);
		for (TripPart part : TripPart.values()) {
			data.put(part.path(), trips.parts(part, spaceId, tripId));
		}
		@SuppressWarnings("unchecked")
		List<Map<String, Object>> expenses = (List<Map<String, Object>>) data.get(TripPart.EXPENSES.path());
		data.put("settlement", Settlement.compute(expenses, memberIds(spaceId), (String) trip.get("currency"),
				(Double) trip.get("rateToKrw")));
		return data;
	}

	/** 여행 저장. 기간을 줄이면 넘치는 일차의 항목은 마지막 일차로 옮긴다. @return 저장 후 버전 */
	@Transactional
	public long saveTrip(AppUser me, String spaceId, String tripId, Map<String, Object> body) {
		spaces.require(me, spaceId, Role.EDITOR);
		requireId(tripId);
		Trip t = toTrip(body);
		String now = Instant.now().toString();
		long version = trips.upsertTrip(spaceId, me.id(), tripId, t, expectedVersion(body), now);
		trips.clampDays(spaceId, tripId, days(t.startDate(), t.endDate()), me.id(), now);
		return version;
	}

	/** 여행과 딸린 것 모두, 티켓 파일까지 */
	@Transactional
	public void deleteTrip(AppUser me, String spaceId, String tripId) {
		spaces.require(me, spaceId, Role.EDITOR);
		requireTrip(spaceId, tripId);
		List<String> fileIds = trips.ticketFileIds(spaceId, tripId, null);
		trips.deleteTrip(spaceId, tripId);
		files.delete(spaceId, fileIds);
	}

	/** 장소·티켓·준비물·경비 1건 저장. @return 저장 후 버전 */
	@Transactional
	public long savePart(AppUser me, String spaceId, String tripId, TripPart part, String id, Map<String, Object> body) {
		spaces.require(me, spaceId, Role.EDITOR);
		requireId(id);
		Map<String, Object> trip = requireTrip(spaceId, tripId);
		int days = days((String) trip.get("startDate"), (String) trip.get("endDate"));
		Map<String, Object> clean = switch (part) {
			case PLACES -> withParent(spaceId, tripId, id, toPlace(body, days), body);
			case TICKETS -> toTicket(spaceId, tripId, body, days);
			case CHECKS -> toCheck(spaceId, body);
			case EXPENSES -> toExpense(me, spaceId, tripId, body, days, (String) trip.get("currency"));
			case NOTES -> toNote(body);
		};
		String now = Instant.now().toString();
		long version = trips.upsertPart(part, spaceId, tripId, me.id(), id, clean, expectedVersion(body), now);
		if (part == TripPart.PLACES) {
			trips.syncChildren(spaceId, tripId, id, (Integer) clean.get("dayNo"), me.id(), now);
		}
		return version;
	}

	/**
	 * 하위 일정: parentRef 는 같은 여행의 일정(일차 있음, 그 자신은 하위가 아님)이어야 하고, 일차는 상위를 따른다.
	 * 하위 일정이 있는 일정은 하위가 될 수 없다 (한 단계만). 가고 싶은 곳(일차 없음)은 상위가 없다.
	 */
	private Map<String, Object> withParent(String spaceId, String tripId, String id, Map<String, Object> c, Map<String, Object> body) {
		String parentRef = text(body.get("parentRef"));
		if (parentRef.isEmpty() || c.get("dayNo") == null) {
			c.put("parentRef", "");
			return c;
		}
		requireId(parentRef);
		TripRepository.PlaceLink parent = trips.placeLink(spaceId, tripId, parentRef)
			.orElseThrow(() -> new IllegalArgumentException("상위 일정이 없습니다"));
		if (parentRef.equals(id) || parent.dayNo() == null || !parent.parentRef().isEmpty()) {
			throw new IllegalArgumentException("그 일정 아래에는 넣을 수 없습니다");
		}
		if (trips.hasChildren(spaceId, tripId, id)) {
			throw new IllegalArgumentException("하위 일정이 있는 일정은 하위로 넣을 수 없습니다");
		}
		c.put("dayNo", parent.dayNo());
		c.put("parentRef", parentRef);
		return c;
	}

	/** 1건 삭제. 티켓이면 파일도 지우고, 지운 장소·티켓을 가리키던 연결은 끊는다 */
	@Transactional
	public boolean deletePart(AppUser me, String spaceId, String tripId, TripPart part, String id) {
		spaces.require(me, spaceId, Role.EDITOR);
		requireId(id);
		requireTrip(spaceId, tripId);
		List<String> fileIds = part == TripPart.TICKETS ? trips.ticketFileIds(spaceId, tripId, id) : List.of();
		boolean deleted = trips.deletePart(part, spaceId, tripId, id);
		trips.unlink(part, spaceId, tripId, id);
		files.delete(spaceId, fileIds);
		return deleted;
	}

	/** 장소 순서·일차 한 번에 (끌어 옮기기). days.get(0) = 1일차 장소 id 순서 */
	@Transactional
	public void orderPlaces(AppUser me, String spaceId, String tripId, List<List<String>> days) {
		spaces.require(me, spaceId, Role.EDITOR);
		Map<String, Object> trip = requireTrip(spaceId, tripId);
		if (days == null || days.size() > days((String) trip.get("startDate"), (String) trip.get("endDate"))) {
			throw new IllegalArgumentException("여행 일수보다 많은 일차");
		}
		Set<String> seen = new HashSet<>();
		for (List<String> ids : days) {
			for (String id : ids == null ? List.<String>of() : ids) {
				requireId(id);
				if (!seen.add(id)) {
					throw new IllegalArgumentException("같은 장소가 두 번 있습니다");
				}
			}
		}
		trips.orderPlaces(spaceId, tripId, days.stream().map(d -> d == null ? List.<String>of() : d).toList());
	}

	/**
	 * 경비를 하루가계부의 변동지출로 보낸다 (하루가계부 권한 + 그 가계부 공간의 편집 권한).
	 * 원화로 바꿔 보내고(환율 규칙은 정산과 같음), 이미 보낸 경비·내 몫이 없는 경비는 건너뛴다.
	 * 날짜는 그 일차의 날짜(일차가 없으면 여행 첫날), 내용은 "여행 이름 · 경비 내용".
	 *
	 * @param mineOnly true 면 내 몫만, false 면 전체 금액
	 * @return {sent, skipped: [{id, reason}]}
	 */
	@Transactional
	public Map<String, Object> sendToLedger(AppUser me, String spaceId, String tripId, String ledgerSpaceId,
			List<String> expenseIds, boolean mineOnly, String major) {
		if (!me.ledger()) {
			throw new Forbidden("ledger_denied");
		}
		spaces.require(me, spaceId, Role.VIEWER);
		spaces.require(me, ledgerSpaceId, Role.EDITOR);
		Map<String, Object> trip = requireTrip(spaceId, tripId);
		String category = text(major).isEmpty() ? "여행" : required(major, "대분류", 50);
		LocalDate start = LocalDate.parse((String) trip.get("startDate"));
		List<String> members = memberIds(spaceId);
		Set<String> wanted = new HashSet<>(expenseIds == null ? List.of() : expenseIds);
		int sent = 0;
		List<Map<String, Object>> skipped = new ArrayList<>();
		for (Map<String, Object> e : trips.parts(TripPart.EXPENSES, spaceId, tripId)) {
			String id = (String) e.get("id");
			if (!wanted.contains(id)) {
				continue;
			}
			if (!((String) e.get("ledgerRef")).isEmpty()) {
				skipped.add(Map.of("id", id, "reason", "이미 보냄"));
				continue;
			}
			String currency = (String) e.get("currency");
			BigDecimal rate = Settlement.rate(currency, (Double) e.get("rateToKrw"), (String) trip.get("currency"),
					(Double) trip.get("rateToKrw"));
			if (rate == null) {
				skipped.add(Map.of("id", id, "reason", "환율 없음"));
				continue;
			}
			long amount = (Long) e.get("amount");
			if (mineOnly) {
				@SuppressWarnings("unchecked")
				List<String> split = (List<String>) e.get("splitWith");
				amount = Settlement.shareOf(amount, Settlement.people(split, members, (String) e.get("paidBy")), me.id());
			}
			long krw = Settlement.toKrw(amount, currency, rate);
			if (krw <= 0) {
				skipped.add(Map.of("id", id, "reason", "내 몫 없음"));
				continue;
			}
			Long day = (Long) e.get("dayNo");
			String memo = trip.get("title") + " · " + e.get("title");
			Map<String, Object> entry = new LinkedHashMap<>();
			entry.put("date", (day == null ? start : start.plusDays(day - 1)).toString());
			entry.put("kind", "variable");
			entry.put("major", category);
			entry.put("memo", memo.length() > 500 ? memo.substring(0, 500) : memo);
			entry.put("amount", krw);
			String entryId = Ids.newId("le");
			ledger.saveEntry(me, ledgerSpaceId, entryId, entry);
			trips.markSent(spaceId, tripId, id, entryId);
			sent++;
		}
		return Map.of("sent", sent, "skipped", skipped);
	}

	/** 백업용: 공간 하나의 여행 전체 */
	@Transactional(readOnly = true)
	public List<Map<String, Object>> exportSpace(String spaceId) {
		List<Map<String, Object>> result = new ArrayList<>();
		for (Map<String, Object> trip : trips.trips(List.of(spaceId))) {
			Map<String, Object> t = new LinkedHashMap<>(trip);
			for (TripPart part : TripPart.values()) {
				t.put(part.path(), trips.parts(part, spaceId, (String) trip.get("id")));
			}
			result.add(t);
		}
		return result;
	}

	private Map<String, Object> requireTrip(String spaceId, String tripId) {
		requireId(tripId);
		return trips.trip(spaceId, tripId).orElseThrow(() -> new NotFound("여행이 없습니다"));
	}

	/** 시작일 ~ 끝날 일수 (둘 다 포함) */
	static int days(String start, String end) {
		return (int) ChronoUnit.DAYS.between(LocalDate.parse(start), LocalDate.parse(end)) + 1;
	}

	// ───────── 입력 검사 ─────────

	private Trip toTrip(Map<String, Object> body) {
		String start = date(body.get("startDate"), "시작일");
		String end = date(body.get("endDate"), "끝날");
		if (end.compareTo(start) < 0) {
			throw new IllegalArgumentException("끝날은 시작일 이후");
		}
		if (days(start, end) > MAX_DAYS) {
			throw new IllegalArgumentException("여행은 " + MAX_DAYS + "일까지");
		}
		String timezone = text(body.get("timezone"));
		if (!timezone.isEmpty()) {
			try {
				ZoneId.of(timezone);
			} catch (DateTimeException e) {
				throw new IllegalArgumentException("시간대 형식이 아닙니다");
			}
		}
		String currency = text(body.get("currency"));
		return new Trip(required(body.get("title"), "여행 이름", 100), optional(body.get("destination"), "여행지", 100),
				start, end, timezone, currency.isEmpty() ? "KRW" : currency(currency), rate(body.get("rateToKrw")),
				optional(body.get("memo"), "메모", 1000));
	}

	private static Map<String, Object> toPlace(Map<String, Object> body, int days) {
		Map<String, Object> c = new LinkedHashMap<>();
		c.put("dayNo", day(body.get("dayNo"), days, false)); // 없으면 "가고 싶은 곳" (날을 아직 안 정한 후보)
		c.put("sort", decimal(body.get("sort")));
		String time = text(body.get("time"));
		if (!time.isEmpty() && !TIME.matcher(time).matches()) {
			throw new IllegalArgumentException("시간 형식은 HH:mm");
		}
		c.put("time", time);
		c.put("name", required(body.get("name"), "장소 이름", 200));
		c.put("category", oneOf(body.get("category"), PLACE_CATEGORIES, "etc"));
		c.put("memo", optional(body.get("memo"), "메모", 1000));
		c.put("address", optional(body.get("address"), "주소", 300));
		c.put("placeId", optional(body.get("placeId"), "장소 id", 300));
		c.put("lat", coordinate(body.get("lat"), 90));
		c.put("lng", coordinate(body.get("lng"), 180));
		c.put("moveMode", oneOf(body.get("moveMode"), MOVE_MODES, ""));
		c.put("moveMinutes", integer(body.get("moveMinutes"), "이동 시간(분)", 0, 1440));
		c.put("moveMemo", optional(body.get("moveMemo"), "이동 메모", 200));
		c.put("area", optional(body.get("area"), "도시", 50));
		c.put("must", Boolean.TRUE.equals(body.get("must")));
		// 예상 금액 (계획, 통화 최소 단위). 0·비움 = 없음. 통화가 비면 여행 통화
		long budget = body.get("budget") instanceof Number n && n.doubleValue() == Math.floor(n.doubleValue()) ? n.longValue() : 0;
		if (budget < 0 || budget > MAX_AMOUNT) {
			throw new IllegalArgumentException("예상 금액은 0 이상 정수 (통화 최소 단위)");
		}
		String budgetCurrency = text(body.get("budgetCurrency"));
		c.put("budget", budget == 0 ? null : budget);
		c.put("budgetCurrency", budget == 0 || budgetCurrency.isEmpty() ? "" : currency(budgetCurrency));
		// 갔어요: 일정(일차 있음)만. 표시한 시각은 화면이 보낸 값(없으면 지금)
		boolean visited = c.get("dayNo") != null && Boolean.TRUE.equals(body.get("visited"));
		String visitedAt = text(body.get("visitedAt"));
		c.put("visited", visited);
		c.put("visitedAt", !visited ? "" : visitedAt.isEmpty() || visitedAt.length() > 40 ? Instant.now().toString() : visitedAt);
		return c;
	}

	private Map<String, Object> toTicket(String spaceId, String tripId, Map<String, Object> body, int days) {
		List<String> fileIds = idList(body.get("fileIds"));
		if (fileIds.isEmpty() || fileIds.size() > MAX_FILES) {
			throw new IllegalArgumentException("티켓 파일은 1~" + MAX_FILES + "개");
		}
		if (files.existingIn(spaceId, fileIds).size() != fileIds.size()) {
			throw new IllegalArgumentException("없는 파일이 있습니다");
		}
		String placeRef = text(body.get("placeRef"));
		if (!placeRef.isEmpty() && !trips.partExists(TripPart.PLACES, spaceId, tripId, placeRef)) {
			throw new IllegalArgumentException("이 여행의 장소가 아닙니다");
		}
		Map<String, Object> c = new LinkedHashMap<>();
		c.put("fileIds", fileIds);
		c.put("category", oneOf(body.get("category"), TICKET_CATEGORIES, "etc"));
		c.put("title", required(body.get("title"), "티켓 이름", 200));
		c.put("memo", optional(body.get("memo"), "메모", 1000));
		c.put("dayNo", day(body.get("dayNo"), days, false));
		c.put("placeRef", placeRef);
		c.put("sort", decimal(body.get("sort")));
		return c;
	}

	private static Map<String, Object> toNote(Map<String, Object> body) {
		String text = text(body.get("body"));
		if (text.length() > MAX_NOTE) {
			throw new IllegalArgumentException("메모는 " + MAX_NOTE + "자까지");
		}
		Map<String, Object> c = new LinkedHashMap<>();
		c.put("title", required(body.get("title"), "메모 제목", 200));
		c.put("body", text);
		c.put("pinned", Boolean.TRUE.equals(body.get("pinned")));
		c.put("sort", decimal(body.get("sort")));
		return c;
	}

	private Map<String, Object> toCheck(String spaceId, Map<String, Object> body) {
		String assignee = text(body.get("assigneeId"));
		if (!assignee.isEmpty() && !memberIds(spaceId).contains(assignee)) {
			throw new IllegalArgumentException("이 공간의 멤버가 아닙니다");
		}
		Map<String, Object> c = new LinkedHashMap<>();
		c.put("title", required(body.get("title"), "준비물", 200));
		c.put("assigneeId", assignee);
		c.put("done", Boolean.TRUE.equals(body.get("done")));
		c.put("sort", decimal(body.get("sort")));
		c.put("group", optional(body.get("group"), "목록 이름", 30)); // 비우면 화면에서 '준비물'
		return c;
	}

	/** 낸 사람이 비어 있으면 나, 나눌 사람이 비어 있으면 멤버 모두 (정산 때 그 시점의 멤버) */
	private Map<String, Object> toExpense(AppUser me, String spaceId, String tripId, Map<String, Object> body, int days,
			String tripCurrency) {
		long amount = body.get("amount") instanceof Number n && n.doubleValue() == Math.floor(n.doubleValue())
				? n.longValue() : 0;
		if (amount <= 0 || amount > MAX_AMOUNT) {
			throw new IllegalArgumentException("금액은 1 이상 정수 (통화 최소 단위)");
		}
		String currency = text(body.get("currency"));
		List<String> members = memberIds(spaceId);
		String paidBy = text(body.get("paidBy"));
		if (paidBy.isEmpty()) {
			paidBy = me.id();
		}
		if (!members.contains(paidBy)) {
			throw new IllegalArgumentException("낸 사람이 이 공간의 멤버가 아닙니다");
		}
		List<String> split = new ArrayList<>(new java.util.LinkedHashSet<>(idList(body.get("splitWith"))));
		if (!members.containsAll(split)) {
			throw new IllegalArgumentException("나눌 사람이 이 공간의 멤버가 아닙니다");
		}
		String ticketRef = text(body.get("ticketRef"));
		if (!ticketRef.isEmpty() && !trips.partExists(TripPart.TICKETS, spaceId, tripId, ticketRef)) {
			throw new IllegalArgumentException("이 여행의 티켓이 아닙니다");
		}
		String placeRef = text(body.get("placeRef"));
		if (!placeRef.isEmpty() && !trips.partExists(TripPart.PLACES, spaceId, tripId, placeRef)) {
			throw new IllegalArgumentException("이 여행의 일정이 아닙니다");
		}
		Map<String, Object> c = new LinkedHashMap<>();
		c.put("dayNo", day(body.get("dayNo"), days, false));
		c.put("title", required(body.get("title"), "내용", 200));
		c.put("category", oneOf(body.get("category"), EXPENSE_CATEGORIES, "etc"));
		c.put("amount", amount);
		c.put("currency", currency.isEmpty() ? tripCurrency : currency(currency));
		c.put("rateToKrw", rate(body.get("rateToKrw")));
		c.put("paidBy", paidBy);
		c.put("splitWith", split);
		c.put("ticketRef", ticketRef);
		c.put("placeRef", placeRef);
		c.put("pay", oneOf(body.get("pay"), PAY_METHODS, "")); // 비우면 안 정함
		return c;
	}

	private List<String> memberIds(String spaceId) {
		return spaces.membersOf(List.of(spaceId)).getOrDefault(spaceId, List.of()).stream()
			.map(m -> (String) m.get("id")).toList();
	}

	private static Long expectedVersion(Map<String, Object> body) {
		return body.get("version") instanceof Number n && n.longValue() > 0 ? n.longValue() : null;
	}

	private static void requireId(String id) {
		if (id == null || !ID.matcher(id).matches()) {
			throw new IllegalArgumentException("잘못된 id");
		}
	}

	private static String date(Object value, String label) {
		String s = text(value);
		try {
			return LocalDate.parse(s).toString();
		} catch (DateTimeParseException e) {
			throw new IllegalArgumentException(label + " 날짜 형식이 아닙니다");
		}
	}

	/** 일차. required 가 아니면 비어 있거나 0 일 때 null */
	private static Integer day(Object value, int days, boolean required) {
		Integer d;
		try {
			d = integer(value, "일차", 0, days);
		} catch (IllegalArgumentException e) {
			d = -1;
		}
		if (d == null || d == 0) {
			if (required) {
				throw new IllegalArgumentException("일차는 1~" + days);
			}
			return null;
		}
		if (d < 0) {
			throw new IllegalArgumentException("일차는 1~" + days);
		}
		return d;
	}

	private static Integer integer(Object value, String label, int min, int max) {
		if (value == null || "".equals(value)) {
			return null;
		}
		if (!(value instanceof Number n) || n.doubleValue() != Math.floor(n.doubleValue())
				|| n.doubleValue() < min || n.doubleValue() > max) {
			throw new IllegalArgumentException(label + "은(는) " + min + "~" + max);
		}
		return n.intValue();
	}

	private static Double decimal(Object value) {
		return value instanceof Number n && Double.isFinite(n.doubleValue()) ? n.doubleValue() : 0.0;
	}

	private static Double coordinate(Object value, double limit) {
		if (value == null || "".equals(value)) {
			return null;
		}
		if (!(value instanceof Number n) || Math.abs(n.doubleValue()) > limit) {
			throw new IllegalArgumentException("좌표 범위를 벗어났습니다");
		}
		return n.doubleValue();
	}

	/** 환율 (그 통화 1단위 = 몇 원). 비어 있거나 0 이면 null */
	private static BigDecimal rate(Object value) {
		if (value == null || "".equals(value) || value instanceof Number n && n.doubleValue() == 0) {
			return null;
		}
		if (!(value instanceof Number n) || n.doubleValue() < 0 || n.doubleValue() > 1_000_000) {
			throw new IllegalArgumentException("환율은 0보다 큰 숫자");
		}
		return BigDecimal.valueOf(n.doubleValue());
	}

	private static String currency(String code) {
		try {
			if (CURRENCY.matcher(code).matches()) {
				Currency.getInstance(code);
				return code;
			}
		} catch (IllegalArgumentException e) {
			// 아래로
		}
		throw new IllegalArgumentException("통화 코드가 아닙니다 (예: KRW, JPY, USD)");
	}

	private static String oneOf(Object value, Set<String> allowed, String fallback) {
		String s = text(value);
		return allowed.contains(s) ? s : fallback;
	}

	private static List<String> idList(Object value) {
		List<String> ids = new ArrayList<>();
		if (value instanceof List<?> list) {
			for (Object o : list) {
				String s = text(o);
				requireId(s);
				ids.add(s);
			}
		}
		return ids;
	}

	private static String required(Object value, String label, int max) {
		String s = text(value);
		if (s.isEmpty() || s.length() > max) {
			throw new IllegalArgumentException(label + "은(는) 1~" + max + "자");
		}
		return s;
	}

	private static String optional(Object value, String label, int max) {
		String s = text(value);
		if (s.length() > max) {
			throw new IllegalArgumentException(label + "은(는) " + max + "자까지");
		}
		return s;
	}

	private static String text(Object value) {
		return value == null ? "" : value.toString().strip();
	}
}
