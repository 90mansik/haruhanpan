package com.haruhanpan;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.forwardedUrl;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.haruhanpan.auth.LoginAttemptService;
import com.haruhanpan.wiki.WikiFiles;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 하루여행: 여행·장소·티켓·준비물·경비 저장, 권한, 버전 충돌, 입력 검사, 순서, 기간 줄이기, 파일 정리, 정산 */
@SpringBootTest
@AutoConfigureMockMvc
@DirtiesContext(classMode = DirtiesContext.ClassMode.AFTER_EACH_TEST_METHOD)
class TripTest {

	@DynamicPropertySource
	static void props(DynamicPropertyRegistry registry) {
		TestSupport.register(registry, "trip" + System.nanoTime());
	}

	@Autowired
	MockMvc mvc;

	@Autowired
	JsonMapper json;

	@Autowired
	LoginAttemptService attempts;

	@Autowired
	WikiFiles wikiFiles;

	@Autowired
	JdbcClient jdbc;

	String team;
	String base;

	@BeforeEach
	void createTeamTrip() throws Exception {
		attempts.reset();
		team = body(as("haru", post("/api/spaces"), "{\"name\":\"우리집\",\"color\":\"#16a34a\"}")).get("id").asString();
		signup(invite("editor"), "kim", "김철수");
		signup(invite("viewer"), "lee", "이영희");
		base = "/api/trip/spaces/" + team + "/trips/t1";
		saveTrip("haru", "{\"title\":\"도쿄\",\"destination\":\"일본 도쿄\",\"startDate\":\"2026-12-18\","
				+ "\"endDate\":\"2026-12-21\",\"timezone\":\"Asia/Tokyo\",\"currency\":\"JPY\",\"rateToKrw\":9.05}")
			.andExpect(status().isOk());
	}

	// ───────── 도우미 ─────────

	private ResultActions as(String login, MockHttpServletRequestBuilder req, String content) throws Exception {
		req.with(user(login)).with(csrf());
		if (content != null) {
			req.contentType(MediaType.APPLICATION_JSON).content(content);
		}
		return mvc.perform(req);
	}

	private JsonNode body(ResultActions r) throws Exception {
		return json.readTree(r.andReturn().getResponse().getContentAsString());
	}

	private String invite(String role) throws Exception {
		return body(as("haru", post("/api/spaces/" + team + "/invites"), "{\"role\":\"" + role + "\"}")
			.andExpect(status().isOk())).get("token").asString();
	}

	private void signup(String token, String login, String name) throws Exception {
		mvc.perform(post("/api/invites/accept").with(csrf()).contentType(MediaType.APPLICATION_JSON)
				.content("{\"token\":\"" + token + "\",\"login\":\"" + login + "\",\"name\":\"" + name
						+ "\",\"password\":\"" + TestSupport.PASSWORD + "\"}"))
			.andExpect(status().isOk());
	}

	private String userId(String login) throws Exception {
		return body(mvc.perform(get("/api/trip/meta").with(user(login)))).get("me").get("id").asString();
	}

	private ResultActions saveTrip(String login, String content) throws Exception {
		return as(login, put(base), content);
	}

	private ResultActions part(String login, String part, String id, String content) throws Exception {
		return as(login, put(base + "/" + part + "/" + id), content);
	}

	private JsonNode trip(String login) throws Exception {
		return body(mvc.perform(get(base).with(user(login))).andExpect(status().isOk()));
	}

	private static JsonNode find(JsonNode list, String id) {
		for (JsonNode n : list) {
			if (id.equals(n.get("id").asString())) {
				return n;
			}
		}
		return null;
	}

	private static List<String> ids(JsonNode list) {
		List<String> ids = new ArrayList<>();
		list.forEach(n -> ids.add(n.get("id").asString() + "@" + n.get("dayNo").asInt()));
		return ids;
	}

	private String upload(String login, String space) throws Exception {
		return body(mvc.perform(multipart("/api/spaces/" + space + "/files")
				.file(new MockMultipartFile("file", "ticket.png", "image/png", WikiTest.PNG))
				.with(user(login)).with(csrf()))
			.andExpect(status().isOk())).get("file").get("id").asString();
	}

	static final byte[] PDF = "%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF".getBytes();

	private ResultActions uploadPdf(String kind) throws Exception {
		var req = multipart("/api/spaces/" + team + "/files").file(new MockMultipartFile("file", "e-ticket.pdf", "application/pdf", PDF));
		if (kind != null) {
			req.param("kind", kind);
		}
		return mvc.perform(req.with(user("kim")).with(csrf()));
	}

	/** 하루가계부 권한 주기 */
	private void allowLedger(String login) throws Exception {
		as("haru", put("/api/admin/users/permissions"), "[{\"id\":\"" + userId(login) + "\",\"ledger\":true}]").andExpect(status().isOk());
	}

	// ───────── 테스트 ─────────

	@Test
	void 여행_목록과_한_번에_받기() throws Exception {
		JsonNode meta = body(mvc.perform(get("/api/trip/meta").with(user("lee"))).andExpect(status().isOk()));
		assertThat(meta.get("trips")).hasSize(1);
		assertThat(meta.get("trips").get(0).get("title").asString()).isEqualTo("도쿄");
		assertThat(meta.get("spaces").toString()).contains("members");

		part("kim", "places", "p1", "{\"dayNo\":1,\"sort\":1,\"time\":\"10:00\",\"name\":\"센소지\",\"category\":\"sight\","
				+ "\"address\":\"東京都台東区浅草2-3-1\",\"moveMode\":\"walk\",\"moveMinutes\":10}").andExpect(status().isOk());
		part("kim", "checks", "c1", "{\"title\":\"여권\",\"assigneeId\":\"" + userId("lee") + "\"}").andExpect(status().isOk());
		JsonNode t = trip("lee");
		assertThat(t.get("trip").get("currency").asString()).isEqualTo("JPY");
		assertThat(t.get("trip").get("rateToKrw").asDouble()).isEqualTo(9.05);
		JsonNode p = t.get("places").get(0);
		assertThat(p.get("name").asString()).isEqualTo("센소지");
		assertThat(p.get("time").asString()).isEqualTo("10:00");
		assertThat(p.get("lat").isNull()).isTrue(); // 지도는 2차
		assertThat(p.get("moveMinutes").asInt()).isEqualTo(10);
		assertThat(p.get("createdBy").asString()).isEqualTo(userId("kim"));
		assertThat(t.get("checks").get(0).get("done").asBoolean()).isFalse();
		assertThat(t.get("tickets")).isEmpty();
		assertThat(t.get("settlement").get("byCurrency")).isEmpty();
	}

	@Test
	void 권한_보기는_조회만_멤버가_아니면_못_봄() throws Exception {
		trip("lee");
		saveTrip("lee", "{\"title\":\"x\",\"startDate\":\"2026-12-18\",\"endDate\":\"2026-12-18\"}").andExpect(status().isForbidden());
		part("lee", "places", "p1", "{\"dayNo\":1,\"name\":\"x\"}").andExpect(status().isForbidden());
		as("lee", delete(base), null).andExpect(status().isForbidden());

		// kim 은 haru 의 개인 공간 멤버가 아니다
		as("haru", put("/api/trip/spaces/sp-owner/trips/mine"), "{\"title\":\"혼자\",\"startDate\":\"2026-12-01\",\"endDate\":\"2026-12-02\"}")
			.andExpect(status().isOk());
		mvc.perform(get("/api/trip/spaces/sp-owner/trips/mine").with(user("kim"))).andExpect(status().isForbidden());
		assertThat(body(mvc.perform(get("/api/trip/meta").with(user("kim")))).get("trips")).hasSize(1);
		// 다른 공간 주소로 남의 여행 id 를 써도 안 됨
		mvc.perform(get("/api/trip/spaces/" + team + "/trips/mine").with(user("kim"))).andExpect(status().isNotFound());
		as("kim", put("/api/trip/spaces/" + team + "/trips/mine"), "{\"title\":\"덮기\",\"startDate\":\"2026-12-01\",\"endDate\":\"2026-12-02\"}")
			.andExpect(status().isBadRequest()); // PK 겹침
		as("kim", put("/api/trip/spaces/" + team + "/trips/nope/places/p1"), "{\"dayNo\":1,\"name\":\"x\"}").andExpect(status().isNotFound());
		as("kim", put(base + "/unknown/x1"), "{}").andExpect(status().isNotFound());
	}

	@Test
	void 버전이_다르면_409() throws Exception {
		saveTrip("kim", "{\"title\":\"도쿄 여행\",\"startDate\":\"2026-12-18\",\"endDate\":\"2026-12-21\",\"version\":1}")
			.andExpect(status().isOk());
		JsonNode res = body(saveTrip("haru", "{\"title\":\"옛 화면\",\"startDate\":\"2026-12-18\",\"endDate\":\"2026-12-21\",\"version\":1}")
			.andExpect(status().isConflict()));
		assertThat(res.get("version").asLong()).isEqualTo(2);

		assertThat(body(part("kim", "checks", "c1", "{\"title\":\"여권\"}")).get("version").asLong()).isEqualTo(1);
		assertThat(body(part("kim", "checks", "c1", "{\"title\":\"여권\",\"done\":true,\"version\":1}")).get("version").asLong()).isEqualTo(2);
		part("haru", "checks", "c1", "{\"title\":\"여권 챙기기\",\"version\":1}").andExpect(status().isConflict());
		assertThat(trip("haru").get("checks").get(0).get("done").asBoolean()).isTrue();
	}

	@Test
	void 입력_검사() throws Exception {
		saveTrip("haru", "{\"title\":\"\",\"startDate\":\"2026-12-18\",\"endDate\":\"2026-12-21\"}").andExpect(status().isBadRequest());
		saveTrip("haru", "{\"title\":\"x\",\"startDate\":\"2026-12-21\",\"endDate\":\"2026-12-18\"}").andExpect(status().isBadRequest());
		saveTrip("haru", "{\"title\":\"x\",\"startDate\":\"2026-01-01\",\"endDate\":\"2026-03-02\"}").andExpect(status().isBadRequest()); // 61일
		saveTrip("haru", "{\"title\":\"x\",\"startDate\":\"2026-12-18\",\"endDate\":\"2026-12-21\",\"currency\":\"YEN\"}").andExpect(status().isBadRequest());
		saveTrip("haru", "{\"title\":\"x\",\"startDate\":\"2026-12-18\",\"endDate\":\"2026-12-21\",\"timezone\":\"Mars/Base\"}").andExpect(status().isBadRequest());
		saveTrip("haru", "{\"title\":\"x\",\"startDate\":\"12/18\",\"endDate\":\"2026-12-21\"}").andExpect(status().isBadRequest());

		part("haru", "places", "p1", "{\"dayNo\":5,\"name\":\"x\"}").andExpect(status().isBadRequest()); // 4일 여행
		part("haru", "places", "p1", "{\"dayNo\":1,\"name\":\"x\",\"area\":\"" + "가".repeat(51) + "\"}").andExpect(status().isBadRequest());
		part("haru", "places", "p1", "{\"dayNo\":1,\"name\":\"x\",\"time\":\"25:00\"}").andExpect(status().isBadRequest());
		part("haru", "places", "p1", "{\"dayNo\":1,\"name\":\"x\",\"lat\":91}").andExpect(status().isBadRequest());
		part("haru", "places", "bad id", "{\"dayNo\":1,\"name\":\"x\"}").andExpect(status().isBadRequest());
		part("haru", "places", "p1", "{\"dayNo\":1,\"name\":\"x\",\"category\":\"??\"}").andExpect(status().isOk());
		assertThat(trip("haru").get("places").get(0).get("category").asString()).isEqualTo("etc");

		part("haru", "checks", "c1", "{\"title\":\"x\",\"assigneeId\":\"u-nobody\"}").andExpect(status().isBadRequest());
		part("haru", "expenses", "e1", "{\"title\":\"x\",\"amount\":0}").andExpect(status().isBadRequest());
		part("haru", "expenses", "e1", "{\"title\":\"x\",\"amount\":1.5}").andExpect(status().isBadRequest());
		part("haru", "expenses", "e1", "{\"title\":\"x\",\"amount\":100,\"paidBy\":\"u-nobody\"}").andExpect(status().isBadRequest());
		part("haru", "expenses", "e1", "{\"title\":\"x\",\"amount\":100,\"splitWith\":[\"u-nobody\"]}").andExpect(status().isBadRequest());
		part("haru", "expenses", "e1", "{\"title\":\"x\",\"amount\":100,\"ticketRef\":\"nope\"}").andExpect(status().isBadRequest());
	}

	@Test
	void 가고_싶은_곳은_일차_없이_두었다가_그날_고른다() throws Exception {
		part("haru", "places", "w1", "{\"name\":\"프라도 미술관\",\"area\":\"마드리드\",\"must\":true}").andExpect(status().isOk());
		part("haru", "places", "w2", "{\"name\":\"산 미겔 시장\",\"area\":\"마드리드\"}").andExpect(status().isOk());
		part("haru", "places", "a", "{\"dayNo\":1,\"name\":\"호텔\"}").andExpect(status().isOk());
		JsonNode w1 = find(trip("haru").get("places"), "w1");
		assertThat(w1.get("dayNo").isNull()).isTrue();
		assertThat(w1.get("area").asString()).isEqualTo("마드리드");
		assertThat(w1.get("must").asBoolean()).isTrue();
		assertThat(find(trip("haru").get("places"), "w2").get("must").asBoolean()).isFalse();

		// 끌어 옮기기·기간 줄이기는 후보를 건드리지 않는다
		as("kim", put(base + "/places/order"), "[[\"a\"]]").andExpect(status().isOk());
		saveTrip("haru", "{\"title\":\"도쿄\",\"startDate\":\"2026-12-18\",\"endDate\":\"2026-12-19\",\"currency\":\"JPY\"}")
			.andExpect(status().isOk());
		assertThat(find(trip("haru").get("places"), "w2").get("dayNo").isNull()).isTrue();

		// 그날 고르기 → 일차가 붙고, 다시 목록으로 돌려놓을 수 있다
		part("kim", "places", "w1", "{\"dayNo\":2,\"name\":\"프라도 미술관\",\"area\":\"마드리드\",\"must\":true,\"version\":1}")
			.andExpect(status().isOk());
		assertThat(find(trip("haru").get("places"), "w1").get("dayNo").asInt()).isEqualTo(2);
		part("kim", "places", "w1", "{\"name\":\"프라도 미술관\",\"area\":\"마드리드\",\"version\":2}").andExpect(status().isOk());
		assertThat(find(trip("haru").get("places"), "w1").get("dayNo").isNull()).isTrue();
		part("lee", "places", "w3", "{\"name\":\"x\"}").andExpect(status().isForbidden());
	}

	@Test
	void 간_곳_표시() throws Exception {
		part("haru", "places", "a", "{\"dayNo\":1,\"name\":\"센소지\",\"visited\":true}").andExpect(status().isOk());
		part("haru", "places", "w", "{\"name\":\"후보\",\"visited\":true}").andExpect(status().isOk()); // 가고 싶은 곳은 표시 안 됨
		JsonNode places = trip("haru").get("places");
		assertThat(find(places, "a").get("visited").asBoolean()).isTrue();
		assertThat(find(places, "a").get("visitedAt").asString()).isNotEmpty();
		assertThat(find(places, "w").get("visited").asBoolean()).isFalse();
		part("kim", "places", "a", "{\"dayNo\":1,\"name\":\"센소지\",\"visited\":false,\"version\":1}").andExpect(status().isOk());
		JsonNode a = find(trip("haru").get("places"), "a");
		assertThat(a.get("visited").asBoolean()).isFalse();
		assertThat(a.get("visitedAt").asString()).isEmpty();
	}

	@Test
	void 경비의_결제_수단() throws Exception {
		part("haru", "expenses", "c", "{\"title\":\"타코\",\"amount\":500,\"pay\":\"cash\"}").andExpect(status().isOk());
		part("haru", "expenses", "k", "{\"title\":\"호텔\",\"amount\":20000,\"pay\":\"card\"}").andExpect(status().isOk());
		part("haru", "expenses", "x", "{\"title\":\"모름\",\"amount\":100,\"pay\":\"bitcoin\"}").andExpect(status().isOk()); // 모르는 값은 안 정함
		JsonNode expenses = trip("haru").get("expenses");
		assertThat(find(expenses, "c").get("pay").asString()).isEqualTo("cash");
		assertThat(find(expenses, "k").get("pay").asString()).isEqualTo("card");
		assertThat(find(expenses, "x").get("pay").asString()).isEmpty();
		part("haru", "expenses", "c", "{\"title\":\"타코\",\"amount\":500,\"version\":1}").andExpect(status().isOk());
		assertThat(find(trip("haru").get("expenses"), "c").get("pay").asString()).isEmpty();
	}

	@Test
	void 메모() throws Exception {
		String body = "픽업 콜센터 +34 93 047 7712\\n" + "가".repeat(5000); // 긴 글 (CLOB)
		part("haru", "notes", "n1", "{\"title\":\"비상 연락처\",\"body\":\"" + body + "\",\"pinned\":true}").andExpect(status().isOk());
		part("kim", "notes", "n2", "{\"title\":\"현지 말\",\"body\":\"Gracias\"}").andExpect(status().isOk());
		part("haru", "notes", "n3", "{\"title\":\"\"}").andExpect(status().isBadRequest());
		part("lee", "notes", "n4", "{\"title\":\"x\"}").andExpect(status().isForbidden());
		JsonNode notes = trip("lee").get("notes");
		assertThat(notes.get(0).get("id").asString()).isEqualTo("n1"); // 고정 먼저
		assertThat(notes.get(0).get("body").asString()).hasSize(5000 + "픽업 콜센터 +34 93 047 7712\n".length());
		as("haru", delete(base + "/notes/n2"), null).andExpect(status().isOk());
		assertThat(trip("haru").get("notes")).hasSize(1);
	}

	@Test
	void 체크리스트는_목록별로() throws Exception {
		part("haru", "checks", "c1", "{\"title\":\"카사 바트요 예매\",\"group\":\"예약할 것\"}").andExpect(status().isOk());
		part("haru", "checks", "c2", "{\"title\":\"여권\"}").andExpect(status().isOk());
		part("haru", "checks", "c3", "{\"title\":\"x\",\"group\":\"" + "가".repeat(31) + "\"}").andExpect(status().isBadRequest());
		JsonNode checks = trip("haru").get("checks");
		assertThat(find(checks, "c1").get("group").asString()).isEqualTo("예약할 것");
		assertThat(find(checks, "c2").get("group").asString()).isEmpty();
	}

	@Test
	void 일정의_예상_금액과_일정에서_쓴_경비() throws Exception {
		part("haru", "places", "p1", "{\"dayNo\":1,\"name\":\"센소지\",\"budget\":2500}").andExpect(status().isOk());
		part("haru", "places", "p2", "{\"dayNo\":1,\"name\":\"면세점\",\"budget\":3000,\"budgetCurrency\":\"USD\"}").andExpect(status().isOk());
		part("haru", "places", "p3", "{\"dayNo\":1,\"name\":\"x\",\"budget\":-1}").andExpect(status().isBadRequest());
		part("haru", "places", "p3", "{\"dayNo\":1,\"name\":\"x\",\"budget\":100,\"budgetCurrency\":\"YEN\"}").andExpect(status().isBadRequest());
		JsonNode places = trip("haru").get("places");
		assertThat(find(places, "p1").get("budget").asLong()).isEqualTo(2500);
		assertThat(find(places, "p1").get("budgetCurrency").asString()).isEmpty(); // 비우면 여행 통화
		assertThat(find(places, "p2").get("budgetCurrency").asString()).isEqualTo("USD");

		part("kim", "expenses", "e1", "{\"title\":\"센소지\",\"amount\":2800,\"dayNo\":1,\"placeRef\":\"p1\"}").andExpect(status().isOk());
		part("kim", "expenses", "e2", "{\"title\":\"x\",\"amount\":100,\"placeRef\":\"nope\"}").andExpect(status().isBadRequest());
		assertThat(trip("haru").get("expenses").get(0).get("placeRef").asString()).isEqualTo("p1");
		// 예상 금액은 정산에 들어가지 않는다 (경비 2800 만)
		assertThat(trip("haru").get("settlement").get("byCurrency").get(0).get("total").asLong()).isEqualTo(2800);

		// 일정을 지우면 경비는 남고 연결만 끊긴다
		as("haru", delete(base + "/places/p1"), null).andExpect(status().isOk());
		JsonNode e1 = trip("haru").get("expenses").get(0);
		assertThat(e1.get("placeRef").asString()).isEmpty();
		assertThat(e1.get("amount").asLong()).isEqualTo(2800);
	}

	@Test
	void 하위_일정은_상위를_따라_다닌다() throws Exception {
		part("haru", "places", "lunch", "{\"dayNo\":1,\"name\":\"점심 식사\"}").andExpect(status().isOk());
		part("haru", "places", "a", "{\"dayNo\":2,\"name\":\"호텔\"}").andExpect(status().isOk());
		// 가고 싶은 곳의 A식당을 점심 식사 아래로: 일차는 상위를 따른다 (3일차를 보내도 1일차)
		part("haru", "places", "food", "{\"name\":\"A식당\",\"area\":\"도쿄\"}").andExpect(status().isOk());
		part("kim", "places", "food", "{\"dayNo\":3,\"name\":\"A식당\",\"time\":\"12:30\",\"parentRef\":\"lunch\",\"version\":1}")
			.andExpect(status().isOk());
		JsonNode food = find(trip("haru").get("places"), "food");
		assertThat(food.get("dayNo").asInt()).isEqualTo(1);
		assertThat(food.get("parentRef").asString()).isEqualTo("lunch");

		// 한 단계만: 하위 아래, 자기 자신, 가고 싶은 곳 아래, 하위가 있는 일정은 안 됨
		part("haru", "places", "x", "{\"dayNo\":1,\"name\":\"x\",\"parentRef\":\"food\"}").andExpect(status().isBadRequest());
		part("haru", "places", "a", "{\"dayNo\":2,\"name\":\"호텔\",\"parentRef\":\"a\"}").andExpect(status().isBadRequest());
		part("haru", "places", "w", "{\"name\":\"후보\"}").andExpect(status().isOk());
		part("haru", "places", "x", "{\"dayNo\":1,\"name\":\"x\",\"parentRef\":\"w\"}").andExpect(status().isBadRequest());
		part("haru", "places", "lunch", "{\"dayNo\":1,\"name\":\"점심 식사\",\"parentRef\":\"a\"}").andExpect(status().isBadRequest());
		part("haru", "places", "x", "{\"dayNo\":1,\"name\":\"x\",\"parentRef\":\"nope\"}").andExpect(status().isBadRequest());

		// 상위를 다른 날로 옮기면 하위도 (대화상자 저장 · 끌어 옮기기에서 하위를 빠뜨려도)
		part("haru", "places", "lunch", "{\"dayNo\":2,\"name\":\"점심 식사\",\"version\":1}").andExpect(status().isOk());
		assertThat(find(trip("haru").get("places"), "food").get("dayNo").asInt()).isEqualTo(2);
		as("kim", put(base + "/places/order"), "[[],[],[\"lunch\"],[\"a\"]]").andExpect(status().isOk());
		assertThat(find(trip("haru").get("places"), "food").get("dayNo").asInt()).isEqualTo(3);

		// 상위가 가고 싶은 곳으로 가거나 지워지면 하위는 그날의 일반 일정
		part("haru", "places", "lunch", "{\"name\":\"점심 식사\"}").andExpect(status().isOk());
		food = find(trip("haru").get("places"), "food");
		assertThat(food.get("dayNo").asInt()).isEqualTo(3);
		assertThat(food.get("parentRef").asString()).isEmpty();
		part("haru", "places", "b", "{\"dayNo\":1,\"name\":\"b\"}").andExpect(status().isOk());
		part("haru", "places", "c", "{\"dayNo\":1,\"name\":\"c\",\"parentRef\":\"b\"}").andExpect(status().isOk());
		as("haru", delete(base + "/places/b"), null).andExpect(status().isOk());
		assertThat(find(trip("haru").get("places"), "c").get("parentRef").asString()).isEmpty();
	}

	@Test
	void 장소_끌어_옮기기와_기간을_줄이면_마지막_일차로() throws Exception {
		for (String p : List.of("a:1", "b:1", "c:2", "d:3", "e:4")) {
			String[] s = p.split(":");
			part("haru", "places", s[0], "{\"dayNo\":" + s[1] + ",\"name\":\"" + s[0] + "\"}").andExpect(status().isOk());
		}
		as("kim", put(base + "/places/order"), "[[\"b\"],[\"c\",\"a\"],[\"d\"],[\"e\"]]").andExpect(status().isOk());
		assertThat(ids(trip("kim").get("places"))).containsExactly("b@1", "c@2", "a@2", "d@3", "e@4");
		assertThat(find(trip("kim").get("places"), "a").get("version").asLong()).isEqualTo(1); // 순서만 바꾸면 버전 그대로

		as("kim", put(base + "/places/order"), "[[\"b\"],[],[],[],[\"a\"]]").andExpect(status().isBadRequest()); // 5일차 없음
		as("kim", put(base + "/places/order"), "[[\"b\",\"b\"]]").andExpect(status().isBadRequest());
		as("lee", put(base + "/places/order"), "[[\"b\"]]").andExpect(status().isForbidden());

		part("haru", "expenses", "e1", "{\"title\":\"라멘\",\"amount\":1200,\"dayNo\":4}").andExpect(status().isOk());
		saveTrip("haru", "{\"title\":\"도쿄\",\"startDate\":\"2026-12-18\",\"endDate\":\"2026-12-19\",\"currency\":\"JPY\"}")
			.andExpect(status().isOk());
		JsonNode t = trip("haru");
		assertThat(ids(t.get("places"))).containsExactly("b@1", "c@2", "a@2", "d@2", "e@2");
		assertThat(t.get("expenses").get(0).get("dayNo").asInt()).isEqualTo(2);
	}

	@Test
	void 티켓_파일은_같은_공간_것만_지우면_파일도_지운다() throws Exception {
		String f1 = upload("kim", team);
		String f2 = upload("kim", team);
		String other = upload("haru", "sp-owner");
		part("kim", "places", "p1", "{\"dayNo\":2,\"name\":\"디즈니랜드\"}").andExpect(status().isOk());

		part("kim", "tickets", "k1", "{\"title\":\"입장권\",\"fileIds\":[\"" + other + "\"]}").andExpect(status().isBadRequest());
		part("kim", "tickets", "k1", "{\"title\":\"입장권\",\"fileIds\":[]}").andExpect(status().isBadRequest());
		part("kim", "tickets", "k1", "{\"title\":\"입장권\",\"fileIds\":[\"" + f1 + "\"],\"placeRef\":\"nope\"}").andExpect(status().isBadRequest());
		part("kim", "tickets", "k1", "{\"title\":\"입장권\",\"category\":\"entry\",\"memo\":\"예약번호 A1\",\"dayNo\":2,"
				+ "\"placeRef\":\"p1\",\"fileIds\":[\"" + f1 + "\",\"" + f2 + "\"]}").andExpect(status().isOk());
		part("kim", "expenses", "e1", "{\"title\":\"입장권\",\"amount\":18000,\"ticketRef\":\"k1\"}").andExpect(status().isOk());
		JsonNode k = trip("lee").get("tickets").get(0);
		assertThat(k.get("fileIds").toString()).isEqualTo("[\"" + f1 + "\",\"" + f2 + "\"]");
		assertThat(k.get("placeRef").asString()).isEqualTo("p1");

		// 하루 지나도 티켓이 쓰는 파일은 정리하지 않는다
		jdbc.sql("UPDATE wiki_files SET created_at = '2000-01-01T00:00:00Z'").update();
		wikiFiles.purgeUnreferenced();
		mvc.perform(get("/files/" + f1).with(user("lee"))).andExpect(status().isOk());
		mvc.perform(get("/files/" + other).with(user("haru"))).andExpect(status().isNotFound()); // 아무도 안 씀

		as("kim", delete(base + "/places/p1"), null).andExpect(status().isOk());
		assertThat(trip("kim").get("tickets").get(0).get("placeRef").asString()).isEmpty();
		as("kim", delete(base + "/tickets/k1"), null).andExpect(status().isOk());
		mvc.perform(get("/files/" + f1).with(user("kim"))).andExpect(status().isNotFound());
		mvc.perform(get("/files/" + f2).with(user("kim"))).andExpect(status().isNotFound());
		assertThat(trip("kim").get("expenses").get(0).get("ticketRef").asString()).isEmpty();
	}

	@Test
	void 경비와_정산() throws Exception {
		String haru = userId("haru");
		String kim = userId("kim");
		String lee = userId("lee");
		part("kim", "expenses", "e1", "{\"title\":\"호텔\",\"category\":\"stay\",\"amount\":30000,\"dayNo\":1}").andExpect(status().isOk());
		part("haru", "expenses", "e2", "{\"title\":\"저녁\",\"amount\":9000,\"paidBy\":\"" + lee + "\",\"splitWith\":[\""
				+ kim + "\",\"" + lee + "\"]}").andExpect(status().isOk());
		part("haru", "expenses", "e3", "{\"title\":\"항공\",\"amount\":450000,\"currency\":\"KRW\",\"splitWith\":[\""
				+ haru + "\",\"" + kim + "\",\"" + lee + "\"]}").andExpect(status().isOk());

		JsonNode t = trip("lee");
		JsonNode e1 = find(t.get("expenses"), "e1");
		assertThat(e1.get("currency").asString()).isEqualTo("JPY"); // 비우면 여행 통화
		assertThat(e1.get("paidBy").asString()).isEqualTo(kim);    // 비우면 저장한 사람
		assertThat(e1.get("splitWith")).isEmpty();                  // 비우면 멤버 모두

		JsonNode s = t.get("settlement");
		JsonNode jpy = s.get("byCurrency").get(0); // 통화 이름 순
		assertThat(jpy.get("currency").asString()).isEqualTo("JPY");
		assertThat(jpy.get("total").asLong()).isEqualTo(39000);
		// 호텔 30000 ÷ 3 = 10000 씩, 저녁 9000 ÷ 2 = 4500 씩 → kim +15500, lee −5500, haru −10000
		assertThat(jpy.get("transfers").toString())
			.contains("\"from\":\"" + haru + "\",\"to\":\"" + kim + "\",\"amount\":10000")
			.contains("\"from\":\"" + lee + "\",\"to\":\"" + kim + "\",\"amount\":5500");
		JsonNode krw = s.get("byCurrency").get(1);
		assertThat(krw.get("transfers")).hasSize(2);
		assertThat(s.get("totalKrw").asLong()).isEqualTo(450000 + 352950); // 39000엔 × 9.05
		assertThat(s.get("unconverted").asInt()).isZero();
	}

	@Test
	void 여행을_지우면_딸린_것과_파일까지_팀_공간을_지워도() throws Exception {
		String f1 = upload("kim", team);
		part("kim", "places", "p1", "{\"dayNo\":1,\"name\":\"x\"}").andExpect(status().isOk());
		part("kim", "tickets", "k1", "{\"title\":\"항공권\",\"fileIds\":[\"" + f1 + "\"]}").andExpect(status().isOk());
		as("kim", delete(base), null).andExpect(status().isOk());
		mvc.perform(get(base).with(user("kim"))).andExpect(status().isNotFound());
		mvc.perform(get("/files/" + f1).with(user("kim"))).andExpect(status().isNotFound());
		assertThat(jdbc.sql("SELECT COUNT(*) FROM trip_places").query(Integer.class).single()).isZero();
		assertThat(jdbc.sql("SELECT COUNT(*) FROM trip_tickets").query(Integer.class).single()).isZero();

		saveTrip("haru", "{\"title\":\"다시\",\"startDate\":\"2026-12-18\",\"endDate\":\"2026-12-19\"}").andExpect(status().isOk());
		part("haru", "checks", "c1", "{\"title\":\"여권\"}").andExpect(status().isOk());
		as("haru", delete("/api/spaces/" + team), null).andExpect(status().isOk());
		assertThat(jdbc.sql("SELECT COUNT(*) FROM trips").query(Integer.class).single()).isZero();
		assertThat(jdbc.sql("SELECT COUNT(*) FROM trip_checks").query(Integer.class).single()).isZero();
	}

	@Test
	void 티켓은_PDF_도_올린다_위키는_이미지만() throws Exception {
		uploadPdf(null).andExpect(status().isBadRequest());
		JsonNode res = body(uploadPdf("ticket").andExpect(status().isOk()));
		assertThat(res.get("file").get("mime").asString()).isEqualTo("application/pdf");
		String id = res.get("file").get("id").asString();
		mvc.perform(get("/files/" + id).with(user("lee")))
			.andExpect(status().isOk())
			.andExpect(header().string("Content-Type", "application/pdf"))
			.andExpect(header().string("Content-Disposition", "inline; filename=\"" + id + ".pdf\""))
			.andExpect(header().string("X-Content-Type-Options", "nosniff"));
		part("kim", "tickets", "k1", "{\"title\":\"전자 항공권\",\"category\":\"flight\",\"fileIds\":[\"" + id + "\"]}").andExpect(status().isOk());
		// 확장자만 PDF 인 다른 파일은 안 됨
		mvc.perform(multipart("/api/spaces/" + team + "/files").param("kind", "ticket")
				.file(new MockMultipartFile("file", "x.pdf", "application/pdf", "<html>".getBytes())).with(user("kim")).with(csrf()))
			.andExpect(status().isBadRequest());
	}

	@Test
	void 경비를_하루가계부로_보내면_원화로_한_번만() throws Exception {
		String kim = userId("kim");
		String lee = userId("lee");
		part("kim", "expenses", "e1", "{\"title\":\"라멘\",\"amount\":3000,\"dayNo\":2,\"splitWith\":[\"" + kim + "\",\"" + lee + "\"]}").andExpect(status().isOk());
		part("kim", "expenses", "e2", "{\"title\":\"택시\",\"amount\":1500,\"currency\":\"USD\"}").andExpect(status().isOk()); // 환율 없음
		part("kim", "expenses", "e3", "{\"title\":\"호텔\",\"amount\":60000,\"splitWith\":[\"" + lee + "\"]}").andExpect(status().isOk()); // kim 몫 없음
		String ask = "{\"ledgerSpace\":\"" + team + "\",\"ids\":[\"e1\",\"e2\",\"e3\"],\"mineOnly\":true}";

		as("kim", post(base + "/expenses/to-ledger"), ask).andExpect(status().isForbidden()); // 가계부 권한 없음
		allowLedger("kim");
		allowLedger("lee");
		as("lee", post(base + "/expenses/to-ledger"), ask).andExpect(status().isForbidden()); // 가계부 공간 보기 권한
		JsonNode res = body(as("kim", post(base + "/expenses/to-ledger"), ask).andExpect(status().isOk()));
		assertThat(res.get("sent").asInt()).isEqualTo(1);
		assertThat(res.get("skipped").toString()).contains("환율 없음").contains("내 몫 없음");

		JsonNode entries = body(mvc.perform(get("/api/ledger/spaces/" + team).param("month", "2026-12").with(user("kim")))
			.andExpect(status().isOk())).get("entries");
		assertThat(entries).hasSize(1);
		JsonNode e = entries.get(0);
		assertThat(e.get("date").asString()).isEqualTo("2026-12-19");          // 2일차
		assertThat(e.get("amount").asLong()).isEqualTo(13575);                 // 1500엔 × 9.05
		assertThat(e.get("kind").asString()).isEqualTo("variable");
		assertThat(e.get("major").asString()).isEqualTo("여행");
		assertThat(e.get("memo").asString()).isEqualTo("도쿄 · 라멘");
		assertThat(find(trip("kim").get("expenses"), "e1").get("ledgerRef").asString()).isEqualTo(e.get("id").asString());

		// 다시 보내도 건너뜀, 경비를 고쳐도 보낸 기록은 남는다
		part("kim", "expenses", "e1", "{\"title\":\"라멘 곱빼기\",\"amount\":3000,\"dayNo\":2}").andExpect(status().isOk());
		assertThat(find(trip("kim").get("expenses"), "e1").get("ledgerRef").asString()).isNotEmpty();
		res = body(as("kim", post(base + "/expenses/to-ledger"),
				"{\"ledgerSpace\":\"" + team + "\",\"ids\":[\"e1\"],\"mineOnly\":false}").andExpect(status().isOk()));
		assertThat(res.get("sent").asInt()).isZero();
	}

	@Test
	void 하루한판_데이터에_여행이_오고_화면_주소() throws Exception {
		JsonNode all = body(mvc.perform(get("/api/all").with(user("lee"))).andExpect(status().isOk()));
		assertThat(all.get("trips")).hasSize(1);
		assertThat(all.get("trips").get(0).get("startDate").asString()).isEqualTo("2026-12-18");
		mvc.perform(get("/trip").with(user("lee"))).andExpect(status().isOk()).andExpect(forwardedUrl("/trip.html"));
	}
}
