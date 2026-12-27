package com.haruhanpan.ledger;

import com.haruhanpan.common.ApiErrors.Conflict;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Types;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.springframework.jdbc.core.SqlParameterValue;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/** 가계부 계획 항목·메모 저장. 모든 쿼리는 space_id 로 범위를 묶는다. */
@Repository
public class LedgerPlanRepository {

	private static final String ITEMS = "ledger_plan_items";
	private static final String NOTES = "ledger_plan_notes";

	private final JdbcClient jdbc;

	public LedgerPlanRepository(JdbcClient jdbc) {
		this.jdbc = jdbc;
	}

	/** 계획이 있는 해 (오래된 해부터) */
	public List<Integer> years(String spaceId) {
		return jdbc.sql("SELECT plan_year FROM ledger_plan_items WHERE space_id = :sid"
				+ " UNION SELECT plan_year FROM ledger_plan_notes WHERE space_id = :sid ORDER BY 1")
			.param("sid", spaceId).query(Integer.class).list();
	}

	public List<PlanItem> items(String spaceId, int year) {
		return jdbc.sql("SELECT * FROM ledger_plan_items WHERE space_id = :sid AND plan_year = :y ORDER BY sort_no, id")
			.param("sid", spaceId).param("y", year).query((rs, n) -> readItem(rs)).list();
	}

	public List<Map<String, Object>> notes(String spaceId, int year) {
		return jdbc.sql("SELECT id, note_type, title, body, sort_no, version FROM ledger_plan_notes"
				+ " WHERE space_id = :sid AND plan_year = :y ORDER BY sort_no, id")
			.param("sid", spaceId).param("y", year)
			.query((rs, n) -> {
				Map<String, Object> m = new LinkedHashMap<>();
				m.put("id", rs.getString("id"));
				m.put("type", rs.getString("note_type"));
				m.put("title", rs.getString("title"));
				m.put("body", nvl(rs.getString("body")));
				m.put("sort", rs.getInt("sort_no"));
				m.put("version", rs.getLong("version"));
				return m;
			})
			.list();
	}

	/** 있으면 수정, 없으면 추가. expectedVersion 이 서버 버전과 다르면 {@link Conflict} */
	public long upsertItem(String spaceId, String userId, String id, int year, PlanItem i, Long expectedVersion, String now) {
		Map<String, Object> p = params(spaceId, userId, id, year, i.sort(), now);
		p.put("span", i.span());
		p.put("kind", i.kind());
		p.put("name", i.name());
		p.put("categories", String.join("\n", i.categories().stream().map(c -> c.major() + "\t" + c.minor()).toList()));
		p.put("person", i.personId());
		p.put("amount", i.amount());
		p.put("memo", i.memo());
		return upsert(ITEMS, "span, kind, name, categories, person_id, amount, memo",
				":span, :kind, :name, :categories, :person, :amount, :memo",
				"span = :span, kind = :kind, name = :name, categories = :categories, person_id = :person,"
						+ " amount = :amount, memo = :memo", p, expectedVersion);
	}

	public long upsertNote(String spaceId, String userId, String id, int year, String type, String title, String body, int sort,
			Long expectedVersion, String now) {
		Map<String, Object> p = params(spaceId, userId, id, year, sort, now);
		p.put("type", type);
		p.put("title", title);
		p.put("body", new SqlParameterValue(Types.CLOB, body));
		return upsert(NOTES, "note_type, title, body", ":type, :title, :body",
				"note_type = :type, title = :title, body = :body", p, expectedVersion);
	}

	public boolean deleteItem(String spaceId, String id) {
		return delete(ITEMS, spaceId, id);
	}

	public boolean deleteNote(String spaceId, String id) {
		return delete(NOTES, spaceId, id);
	}

	private static Map<String, Object> params(String spaceId, String userId, String id, int year, int sort, String now) {
		Map<String, Object> p = new LinkedHashMap<>();
		p.put("id", id);
		p.put("sid", spaceId);
		p.put("y", year);
		p.put("sort", sort);
		p.put("uid", userId);
		p.put("now", now);
		return p;
	}

	private long upsert(String table, String columns, String values, String sets, Map<String, Object> p, Long expected) {
		Optional<Long> current = version(table, p);
		if (current.isEmpty()) {
			jdbc.sql("INSERT INTO " + table + " (id, space_id, plan_year, sort_no, updated_by, updated_at, version, " + columns
					+ ") VALUES (:id, :sid, :y, :sort, :uid, :now, 1, " + values + ")").params(p).update();
			return 1;
		}
		long cur = current.get();
		if (expected != null && expected != cur) {
			throw new Conflict(cur);
		}
		p.put("cur", cur);
		int updated = jdbc.sql("UPDATE " + table + " SET " + sets + ", plan_year = :y, sort_no = :sort, updated_by = :uid,"
				+ " updated_at = :now, version = version + 1 WHERE id = :id AND space_id = :sid AND version = :cur")
			.params(p).update();
		if (updated == 0) {
			throw new Conflict(version(table, p).orElse(0L));
		}
		return cur + 1;
	}

	private Optional<Long> version(String table, Map<String, Object> p) {
		return jdbc.sql("SELECT version FROM " + table + " WHERE id = :id AND space_id = :sid")
			.param("id", p.get("id")).param("sid", p.get("sid")).query(Long.class).optional();
	}

	private boolean delete(String table, String spaceId, String id) {
		return jdbc.sql("DELETE FROM " + table + " WHERE id = :id AND space_id = :sid")
			.param("id", id).param("sid", spaceId).update() > 0;
	}

	private static PlanItem readItem(ResultSet rs) throws SQLException {
		List<Category> categories = new ArrayList<>();
		for (String line : nvl(rs.getString("categories")).split("\n")) {
			if (!line.isBlank()) {
				String[] c = line.split("\t", 2);
				categories.add(new Category(c[0], c.length > 1 ? c[1] : ""));
			}
		}
		return new PlanItem(rs.getString("id"), rs.getString("span"), rs.getString("kind"), rs.getString("name"), categories,
				nvl(rs.getString("person_id")), rs.getLong("amount"), nvl(rs.getString("memo")), rs.getInt("sort_no"),
				rs.getLong("version"));
	}

	private static String nvl(String s) {
		return s == null ? "" : s;
	}

	/** minor 가 비어 있으면 대분류 전체 */
	public record Category(String major, String minor) {
	}

	/** 검사를 마친 계획 항목. categories 가 비어 있으면 "나머지 전부", personId 가 비어 있으면 누구든 */
	public record PlanItem(String id, String span, String kind, String name, List<Category> categories, String personId,
			long amount, String memo, int sort, long version) {
	}
}
