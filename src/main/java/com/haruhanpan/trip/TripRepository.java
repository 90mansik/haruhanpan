package com.haruhanpan.trip;

import com.haruhanpan.common.ApiErrors.Conflict;
import java.math.BigDecimal;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/** 여행과 딸린 표 저장. 모든 쿼리는 space_id 로 범위를 묶는다. */
@Repository
public class TripRepository {

	private static final String TRIP_COLUMNS = "id, space_id, title, destination, start_date, end_date, timezone, currency,"
			+ " rate_to_krw, memo, created_by, updated_by, created_at, updated_at, version";

	private final JdbcClient jdbc;

	public TripRepository(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	/** 여행 기본 정보 (검사된 값) */
	record Trip(String title, String destination, String startDate, String endDate, String timezone, String currency,
			BigDecimal rateToKrw, String memo) {
	}

	// ───────── 여행 ─────────

	/** 여러 공간의 여행 목록 (시작일 늦은 순) */
	public List<Map<String, Object>> trips(Collection<String> spaceIds) {
		if (spaceIds.isEmpty()) {
			return List.of();
		}
		return jdbc.sql("SELECT " + TRIP_COLUMNS + " FROM trips WHERE space_id IN (:sids) ORDER BY start_date DESC, id")
			.param("sids", spaceIds)
			.query((rs, n) -> readTrip(rs))
			.list();
	}

	public Optional<Map<String, Object>> trip(String spaceId, String id) {
		return jdbc.sql("SELECT " + TRIP_COLUMNS + " FROM trips WHERE id = :id AND space_id = :sid")
			.param("id", id).param("sid", spaceId)
			.query((rs, n) -> readTrip(rs))
			.optional();
	}

	public Optional<Long> tripVersion(String spaceId, String id) {
		return jdbc.sql("SELECT version FROM trips WHERE id = :id AND space_id = :sid")
			.param("id", id).param("sid", spaceId).query(Long.class).optional();
	}

	/**
	 * 있으면 수정, 없으면 추가하고 새 버전을 돌려준다. expectedVersion 이 서버 버전과 다르면 {@link Conflict}.
	 * 다른 공간에 같은 id 가 있으면 INSERT 가 PK 위반으로 실패한다.
	 */
	public long upsertTrip(String spaceId, String userId, String id, Trip t, Long expectedVersion, String now) {
		Map<String, Object> p = new LinkedHashMap<>();
		p.put("id", id);
		p.put("sid", spaceId);
		p.put("title", t.title());
		p.put("destination", t.destination());
		p.put("startDate", t.startDate());
		p.put("endDate", t.endDate());
		p.put("timezone", t.timezone());
		p.put("currency", t.currency());
		p.put("rate", t.rateToKrw());
		p.put("memo", t.memo());
		p.put("uid", userId);
		p.put("now", now);
		Optional<Long> current = tripVersion(spaceId, id);
		if (current.isEmpty()) {
			jdbc.sql("""
					INSERT INTO trips (id, space_id, title, destination, start_date, end_date, timezone, currency, rate_to_krw,
					  memo, created_by, updated_by, created_at, updated_at, version)
					VALUES (:id, :sid, :title, :destination, :startDate, :endDate, :timezone, :currency, :rate,
					  :memo, :uid, :uid, :now, :now, 1)
					""")
				.params(p).update();
			return 1;
		}
		long cur = current.get();
		if (expectedVersion != null && expectedVersion != cur) {
			throw new Conflict(cur);
		}
		int updated = jdbc.sql("""
				UPDATE trips
				   SET title = :title, destination = :destination, start_date = :startDate, end_date = :endDate,
				       timezone = :timezone, currency = :currency, rate_to_krw = :rate, memo = :memo,
				       updated_by = :uid, updated_at = :now, version = version + 1
				 WHERE id = :id AND space_id = :sid AND version = :cur
				""")
			.params(p).param("cur", cur).update();
		if (updated == 0) {
			throw new Conflict(tripVersion(spaceId, id).orElse(0L)); // 그 사이 다른 요청이 먼저 바꿈
		}
		return cur + 1;
	}

	/** 여행과 딸린 것 모두 */
	public void deleteTrip(String spaceId, String id) {
		for (TripPart part : TripPart.values()) {
			jdbc.sql("DELETE FROM " + part.table() + " WHERE trip_id = :tid AND space_id = :sid")
				.param("tid", id).param("sid", spaceId).update();
		}
		jdbc.sql("DELETE FROM trips WHERE id = :id AND space_id = :sid").param("id", id).param("sid", spaceId).update();
	}

	/**
	 * 여행 기간을 줄였을 때 days 일차를 넘는 항목을 마지막 일차로 옮긴다.
	 * 장소는 마지막 일차의 기존 장소 뒤에 원래 일차·순서대로 붙는다 (sort_no 는 일차 안에서 offset 보다 작다).
	 */
	public void clampDays(String spaceId, String tripId, int days, String userId, String now) {
		BigDecimal offset = jdbc.sql("SELECT NVL(MAX(sort_no), 0) + 1 FROM trip_places WHERE trip_id = :tid AND space_id = :sid")
			.param("tid", tripId).param("sid", spaceId).query(BigDecimal.class).single();
		jdbc.sql("""
				UPDATE trip_places SET day_no = :days, sort_no = sort_no + :offset * day_no,
				       updated_by = :uid, updated_at = :now, version = version + 1
				 WHERE trip_id = :tid AND space_id = :sid AND day_no > :days
				""")
			.param("days", days).param("offset", offset).param("uid", userId).param("now", now)
			.param("tid", tripId).param("sid", spaceId).update();
		for (TripPart part : List.of(TripPart.TICKETS, TripPart.EXPENSES)) {
			jdbc.sql("UPDATE " + part.table() + " SET day_no = :days, updated_by = :uid, updated_at = :now, version = version + 1"
					+ " WHERE trip_id = :tid AND space_id = :sid AND day_no > :days")
				.param("days", days).param("uid", userId).param("now", now)
				.param("tid", tripId).param("sid", spaceId).update();
		}
	}

	// ───────── 딸린 표 ─────────

	public List<Map<String, Object>> parts(TripPart part, String spaceId, String tripId) {
		return jdbc.sql(part.selectSql()).param("tid", tripId).param("sid", spaceId)
			.query((rs, n) -> part.readRow(rs)).list();
	}

	public Optional<Long> partVersion(TripPart part, String spaceId, String tripId, String id) {
		return jdbc.sql(part.versionSql()).param("id", id).param("tid", tripId).param("sid", spaceId)
			.query(Long.class).optional();
	}

	/** 있으면 수정, 없으면 추가하고 새 버전을 돌려준다 ({@link #upsertTrip} 과 같은 규칙) */
	public long upsertPart(TripPart part, String spaceId, String tripId, String userId, String id,
			Map<String, Object> clean, Long expectedVersion, String now) {
		Map<String, Object> params = part.toParams(clean);
		params.put("id", id);
		params.put("tid", tripId);
		params.put("sid", spaceId);
		params.put("uid", userId);
		params.put("now", now);
		Optional<Long> current = partVersion(part, spaceId, tripId, id);
		if (current.isEmpty()) {
			jdbc.sql(part.insertSql()).params(params).update();
			return 1;
		}
		long cur = current.get();
		if (expectedVersion != null && expectedVersion != cur) {
			throw new Conflict(cur);
		}
		params.put("cur", cur);
		if (jdbc.sql(part.updateSql()).params(params).update() == 0) {
			throw new Conflict(partVersion(part, spaceId, tripId, id).orElse(0L));
		}
		return cur + 1;
	}

	public boolean deletePart(TripPart part, String spaceId, String tripId, String id) {
		return jdbc.sql(part.deleteSql()).param("id", id).param("tid", tripId).param("sid", spaceId).update() > 0;
	}

	/**
	 * 장소 순서·일차를 한 번에 바꾼다 (끌어 옮기기). days.get(0) = 1일차 장소 id 순서.
	 * 내용이 아니라 순서만 바꾸므로 version 은 올리지 않는다 (화면이 가진 버전으로 계속 고칠 수 있게).
	 */
	public void orderPlaces(String spaceId, String tripId, List<List<String>> days) {
		for (int d = 0; d < days.size(); d++) {
			List<String> ids = days.get(d);
			for (int i = 0; i < ids.size(); i++) {
				jdbc.sql("UPDATE trip_places SET day_no = :day, sort_no = :sort WHERE id = :id AND trip_id = :tid AND space_id = :sid")
					.param("day", d + 1).param("sort", i + 1).param("id", ids.get(i)).param("tid", tripId).param("sid", spaceId)
					.update();
			}
		}
		// 하위 일정은 상위와 같은 날 (화면은 상위와 하위를 함께 옮기지만, 빠뜨려도 여기서 맞춘다)
		jdbc.sql("""
				UPDATE trip_places c SET day_no = (SELECT p.day_no FROM trip_places p WHERE p.id = c.parent_ref AND p.trip_id = c.trip_id)
				 WHERE c.trip_id = :tid AND c.space_id = :sid AND c.parent_ref IS NOT NULL
				""").param("tid", tripId).param("sid", spaceId).update();
	}

	record PlaceLink(Integer dayNo, String parentRef) {
	}

	public Optional<PlaceLink> placeLink(String spaceId, String tripId, String id) {
		return jdbc.sql("SELECT day_no, parent_ref FROM trip_places WHERE id = :id AND trip_id = :tid AND space_id = :sid")
			.param("id", id).param("tid", tripId).param("sid", spaceId)
			.query((rs, n) -> new PlaceLink(rs.getObject("day_no") == null ? null : rs.getInt("day_no"), nvl(rs.getString("parent_ref"))))
			.optional();
	}

	public boolean hasChildren(String spaceId, String tripId, String id) {
		return jdbc.sql("SELECT COUNT(*) FROM trip_places WHERE parent_ref = :id AND trip_id = :tid AND space_id = :sid")
			.param("id", id).param("tid", tripId).param("sid", spaceId).query(Long.class).single() > 0;
	}

	/** 일정의 일차가 바뀌면 하위 일정도 그 날로. 가고 싶은 곳(dayNo null)이 되면 하위는 그날의 일반 일정으로 */
	public void syncChildren(String spaceId, String tripId, String id, Integer dayNo, String userId, String now) {
		String set = dayNo == null ? "parent_ref = NULL" : "day_no = :day";
		jdbc.sql("UPDATE trip_places SET " + set + ", updated_by = :uid, updated_at = :now, version = version + 1"
				+ " WHERE parent_ref = :id AND trip_id = :tid AND space_id = :sid" + (dayNo == null ? "" : " AND day_no <> :day"))
			.param("id", id).param("tid", tripId).param("sid", spaceId).param("uid", userId).param("now", now)
			.params(dayNo == null ? Map.of() : Map.of("day", dayNo)).update();
	}

	public boolean partExists(TripPart part, String spaceId, String tripId, String id) {
		return partVersion(part, spaceId, tripId, id).isPresent();
	}

	/** 티켓 id 들(null 이면 여행 전체)이 쓰는 파일 id */
	public List<String> ticketFileIds(String spaceId, String tripId, String ticketId) {
		return jdbc.sql("SELECT file_ids FROM trip_tickets WHERE trip_id = :tid AND space_id = :sid"
				+ (ticketId == null ? "" : " AND id = :id"))
			.param("tid", tripId).param("sid", spaceId).params(ticketId == null ? Map.of() : Map.of("id", ticketId))
			.query(String.class).list().stream().flatMap(s -> TripPart.lines(s).stream()).toList();
	}

	/** 가계부로 보낸 경비에 보낸 내역 id 를 남긴다 */
	public void markSent(String spaceId, String tripId, String expenseId, String ledgerEntryId) {
		jdbc.sql("UPDATE trip_expenses SET ledger_ref = :ref WHERE id = :id AND trip_id = :tid AND space_id = :sid")
			.param("ref", ledgerEntryId).param("id", expenseId).param("tid", tripId).param("sid", spaceId).update();
	}

	/** 지운 장소·티켓을 가리키던 연결을 끊는다 */
	public void unlink(TripPart deleted, String spaceId, String tripId, String id) {
		String sql = switch (deleted) {
			case PLACES -> "UPDATE trip_tickets SET place_ref = NULL WHERE place_ref = :id AND trip_id = :tid AND space_id = :sid";
			case TICKETS -> "UPDATE trip_expenses SET ticket_ref = NULL WHERE ticket_ref = :id AND trip_id = :tid AND space_id = :sid";
			default -> null;
		};
		if (sql != null) {
			jdbc.sql(sql).param("id", id).param("tid", tripId).param("sid", spaceId).update();
		}
		if (deleted == TripPart.PLACES) {
			// 지운 일정의 하위 일정은 그날의 일반 일정으로, 그 일정에서 쓴 경비는 연결만 끊는다
			jdbc.sql("UPDATE trip_places SET parent_ref = NULL WHERE parent_ref = :id AND trip_id = :tid AND space_id = :sid")
				.param("id", id).param("tid", tripId).param("sid", spaceId).update();
			jdbc.sql("UPDATE trip_expenses SET place_ref = NULL WHERE place_ref = :id AND trip_id = :tid AND space_id = :sid")
				.param("id", id).param("tid", tripId).param("sid", spaceId).update();
		}
	}

	private static Map<String, Object> readTrip(ResultSet rs) throws SQLException {
		Map<String, Object> m = new LinkedHashMap<>();
		m.put("id", rs.getString("id"));
		m.put("spaceId", rs.getString("space_id"));
		m.put("title", rs.getString("title"));
		m.put("destination", nvl(rs.getString("destination")));
		m.put("startDate", rs.getString("start_date"));
		m.put("endDate", rs.getString("end_date"));
		m.put("timezone", nvl(rs.getString("timezone")));
		m.put("currency", rs.getString("currency"));
		BigDecimal rate = rs.getBigDecimal("rate_to_krw");
		m.put("rateToKrw", rate == null ? null : rate.doubleValue());
		m.put("memo", nvl(rs.getString("memo")));
		m.put("createdBy", nvl(rs.getString("created_by")));
		m.put("updatedBy", nvl(rs.getString("updated_by")));
		m.put("createdAt", nvl(rs.getString("created_at")));
		m.put("updatedAt", nvl(rs.getString("updated_at")));
		m.put("version", rs.getLong("version"));
		return m;
	}

	private static String nvl(String s) {
		return s == null ? "" : s;
	}
}
