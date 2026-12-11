package com.haruhanpan.trip;

import java.math.BigDecimal;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/**
 * 여행에 딸린 표(장소·티켓·준비물·경비) ↔ 화면 필드. 네 표 모두 "여행 안에서 id 로 1건 저장/삭제"라서
 * {@link com.haruhanpan.data.Collection} 처럼 이 정의 하나로 SQL 을 만든다. 표·컬럼 이름은 여기서만 오고 값은 항상 바인드 변수.
 * 값 검사는 TripService 가 먼저 하고, 여기서는 검사된 값(화면 이름 → 값)을 바인드 변수로 바꾸기만 한다.
 *
 * <p>공통 컬럼(서버가 관리): id, trip_id, space_id, created_by, updated_by, created_at, updated_at, version
 */
enum TripPart {

	PLACES("places", "trip_places", "day_no, sort_no, id",
			num("dayNo", "day_no"), dec("sort", "sort_no"), text("time", "start_time"), text("name"), text("category"),
			text("memo"), text("address"), text("placeId", "place_id"), dec("lat"), dec("lng"),
			text("moveMode", "move_mode"), num("moveMinutes", "move_minutes"), text("moveMemo", "move_memo"),
			text("area"), bool("must"), text("parentRef", "parent_ref"),
			num("budget"), text("budgetCurrency", "budget_currency"), bool("visited"), text("visitedAt", "visited_at")),

	TICKETS("tickets", "trip_tickets", "sort_no, created_at, id",
			list("fileIds", "file_ids"), text("category"), text("title"), text("memo"), num("dayNo", "day_no"),
			text("placeRef", "place_ref"), dec("sort", "sort_no")),

	CHECKS("checks", "trip_checks", "sort_no, created_at, id",
			text("title"), text("assigneeId", "assignee_id"), bool("done"), dec("sort", "sort_no"), text("group", "grp")),

	EXPENSES("expenses", "trip_expenses", "day_no, created_at, id",
			num("dayNo", "day_no"), text("title"), text("category"), num("amount"), text("currency"),
			dec("rateToKrw", "rate_to_krw"), text("paidBy", "paid_by"), list("splitWith", "split_with"),
			text("ticketRef", "ticket_ref"), readOnly("ledgerRef", "ledger_ref"), text("placeRef", "place_ref"), text("pay")),

	/** 메모 탭 (body 는 CLOB). 고정한 메모가 먼저 */
	NOTES("notes", "trip_notes", "pinned DESC, sort_no, created_at, id",
			text("title"), text("body"), bool("pinned"), dec("sort", "sort_no"));

	enum Kind { TEXT, NUM, DEC, BOOL, LIST }

	/** readOnly: 읽기만 하고 저장(1건 upsert)에서는 건드리지 않는 컬럼 (가계부로 보낸 기록처럼 서버가 따로 쓰는 값) */
	record Column(String js, String db, Kind kind, boolean readOnly) {
		Column(String js, String db, Kind kind) {
			this(js, db, kind, false);
		}
	}

	private static final List<Column> SERVER_COLUMNS = List.of(
			new Column("id", "id", Kind.TEXT),
			new Column("createdBy", "created_by", Kind.TEXT),
			new Column("updatedBy", "updated_by", Kind.TEXT),
			new Column("createdAt", "created_at", Kind.TEXT),
			new Column("updatedAt", "updated_at", Kind.TEXT),
			new Column("version", "version", Kind.NUM));

	private final String path;
	private final String table;
	private final String orderBy;
	private final List<Column> writable;

	TripPart(String path, String table, String orderBy, Column... writable) {
		this.path = path;
		this.table = table;
		this.orderBy = orderBy;
		this.writable = List.of(writable);
	}

	/** API 주소와 GET 응답의 키 */
	String path() {
		return path;
	}

	String table() {
		return table;
	}

	static Optional<TripPart> fromPath(String path) {
		return Arrays.stream(values()).filter(p -> p.path.equals(path)).findFirst();
	}

	// ───────── SQL ─────────

	String selectSql() {
		String cols = Stream.concat(SERVER_COLUMNS.stream(), writable.stream()).map(Column::db).collect(Collectors.joining(", "));
		return "SELECT " + cols + " FROM " + table + " WHERE trip_id = :tid AND space_id = :sid ORDER BY " + orderBy;
	}

	String versionSql() {
		return "SELECT version FROM " + table + " WHERE id = :id AND trip_id = :tid AND space_id = :sid";
	}

	private Stream<Column> saved() {
		return writable.stream().filter(c -> !c.readOnly());
	}

	String insertSql() {
		String cols = saved().map(Column::db).collect(Collectors.joining(", "));
		String vals = saved().map(c -> ":" + c.db()).collect(Collectors.joining(", "));
		return "INSERT INTO " + table + " (" + cols + ", id, trip_id, space_id, created_by, updated_by, created_at, updated_at, version)"
				+ " VALUES (" + vals + ", :id, :tid, :sid, :uid, :uid, :now, :now, 1)";
	}

	String updateSql() {
		return "UPDATE " + table + " SET "
				+ saved().map(c -> c.db() + " = :" + c.db()).collect(Collectors.joining(", "))
				+ ", updated_by = :uid, updated_at = :now, version = version + 1"
				+ " WHERE id = :id AND trip_id = :tid AND space_id = :sid AND version = :cur";
	}

	String deleteSql() {
		return "DELETE FROM " + table + " WHERE id = :id AND trip_id = :tid AND space_id = :sid";
	}

	// ───────── 값 변환 ─────────

	/** DB 한 행 → 화면 객체. 텍스트 NULL 은 "", 숫자 NULL 은 null, 목록은 배열 */
	Map<String, Object> readRow(ResultSet rs) throws SQLException {
		Map<String, Object> item = new LinkedHashMap<>();
		for (Column c : SERVER_COLUMNS) {
			item.put(c.js(), read(rs, c));
		}
		for (Column c : writable) {
			item.put(c.js(), read(rs, c));
		}
		return item;
	}

	private static Object read(ResultSet rs, Column c) throws SQLException {
		return switch (c.kind()) {
			case TEXT -> nvl(rs.getString(c.db()));
			case NUM -> {
				long v = rs.getLong(c.db());
				yield rs.wasNull() ? null : v;
			}
			case DEC -> {
				BigDecimal v = rs.getBigDecimal(c.db());
				yield v == null ? null : v.doubleValue();
			}
			case BOOL -> rs.getInt(c.db()) != 0;
			case LIST -> lines(rs.getString(c.db()));
		};
	}

	/** 검사된 값 → 바인드 변수. 빠진 필드는 NULL */
	Map<String, Object> toParams(Map<String, Object> clean) {
		Map<String, Object> params = new LinkedHashMap<>();
		for (Column c : saved().toList()) {
			Object v = clean.get(c.js());
			params.put(c.db(), switch (c.kind()) {
				case TEXT -> v == null || v.toString().isEmpty() ? null : v.toString();
				case NUM, DEC -> v;
				case BOOL -> Boolean.TRUE.equals(v) ? 1 : 0;
				case LIST -> v instanceof List<?> l && !l.isEmpty()
						? l.stream().map(Object::toString).collect(Collectors.joining("\n")) : null;
			});
		}
		return params;
	}

	static List<String> lines(String s) {
		return s == null || s.isEmpty() ? List.of() : List.of(s.split("\n"));
	}

	private static String nvl(String s) {
		return s == null ? "" : s;
	}

	private static Column text(String name) {
		return new Column(name, name, Kind.TEXT);
	}

	private static Column text(String js, String db) {
		return new Column(js, db, Kind.TEXT);
	}

	private static Column num(String name) {
		return new Column(name, name, Kind.NUM);
	}

	private static Column num(String js, String db) {
		return new Column(js, db, Kind.NUM);
	}

	private static Column dec(String name) {
		return new Column(name, name, Kind.DEC);
	}

	private static Column dec(String js, String db) {
		return new Column(js, db, Kind.DEC);
	}

	private static Column bool(String name) {
		return new Column(name, name, Kind.BOOL);
	}

	private static Column readOnly(String js, String db) {
		return new Column(js, db, Kind.TEXT, true);
	}

	private static Column list(String js, String db) {
		return new Column(js, db, Kind.LIST);
	}
}
