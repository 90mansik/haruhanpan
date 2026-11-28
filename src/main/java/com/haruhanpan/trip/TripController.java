package com.haruhanpan.trip;

import com.haruhanpan.account.AppUser;
import com.haruhanpan.common.ApiErrors.NotFound;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 하루여행 API. {part} 는 places · tickets · checks · expenses.
 * <pre>
 * GET    /api/trip/meta                                       나, 내 공간과 멤버, 여행 목록
 * GET    /api/trip/spaces/{sid}/trips/{tid}                   여행 하나 전부 {trip, places, tickets, checks, expenses, settlement}
 * PUT    /api/trip/spaces/{sid}/trips/{tid}                   여행 저장 → {version}. version 이 다르면 409
 * DELETE /api/trip/spaces/{sid}/trips/{tid}                   여행 삭제 (딸린 것·티켓 파일까지)
 * PUT    /api/trip/spaces/{sid}/trips/{tid}/places/order      장소 순서·일차 [[1일차 id…], [2일차 id…]] (version 안 바뀜)
 * PUT    /api/trip/spaces/{sid}/trips/{tid}/{part}/{id}       1건 저장 → {version}
 * DELETE /api/trip/spaces/{sid}/trips/{tid}/{part}/{id}       1건 삭제
 * POST   /api/trip/spaces/{sid}/trips/{tid}/expenses/to-ledger 경비를 하루가계부로 {ledgerSpace, ids, mineOnly, major} → {sent, skipped}
 * </pre>
 * 티켓 파일은 먼저 POST /api/spaces/{sid}/files 로 올리고 받은 id 를 티켓의 fileIds 에 넣는다.
 */
@RestController
@RequestMapping("/api/trip")
public class TripController {

	private final TripService service;

	public TripController(TripService service) {
		this.service = service;
	}

	@GetMapping("/meta")
	public Map<String, Object> meta(AppUser me) {
		return service.meta(me);
	}

	@GetMapping("/spaces/{sid}/trips/{tid}")
	public Map<String, Object> trip(AppUser me, @PathVariable String sid, @PathVariable String tid) {
		return service.trip(me, sid, tid);
	}

	@PutMapping("/spaces/{sid}/trips/{tid}")
	public Map<String, Object> saveTrip(AppUser me, @PathVariable String sid, @PathVariable String tid,
			@RequestBody Map<String, Object> body) {
		return Map.of("ok", true, "version", service.saveTrip(me, sid, tid, body));
	}

	@DeleteMapping("/spaces/{sid}/trips/{tid}")
	public Map<String, Object> deleteTrip(AppUser me, @PathVariable String sid, @PathVariable String tid) {
		service.deleteTrip(me, sid, tid);
		return Map.of("ok", true);
	}

	@PutMapping("/spaces/{sid}/trips/{tid}/places/order")
	public Map<String, Object> orderPlaces(AppUser me, @PathVariable String sid, @PathVariable String tid,
			@RequestBody List<List<String>> days) {
		service.orderPlaces(me, sid, tid, days);
		return Map.of("ok", true);
	}

	@PutMapping("/spaces/{sid}/trips/{tid}/{part}/{id}")
	public Map<String, Object> savePart(AppUser me, @PathVariable String sid, @PathVariable String tid,
			@PathVariable String part, @PathVariable String id, @RequestBody Map<String, Object> body) {
		return Map.of("ok", true, "version", service.savePart(me, sid, tid, partOf(part), id, body));
	}

	@DeleteMapping("/spaces/{sid}/trips/{tid}/{part}/{id}")
	public Map<String, Object> deletePart(AppUser me, @PathVariable String sid, @PathVariable String tid,
			@PathVariable String part, @PathVariable String id) {
		service.deletePart(me, sid, tid, partOf(part), id);
		return Map.of("ok", true);
	}

	@PostMapping("/spaces/{sid}/trips/{tid}/expenses/to-ledger")
	public Map<String, Object> toLedger(AppUser me, @PathVariable String sid, @PathVariable String tid,
			@RequestBody Map<String, Object> body) {
		List<String> ids = body.get("ids") instanceof List<?> l ? l.stream().map(String::valueOf).toList() : List.of();
		return service.sendToLedger(me, sid, tid, String.valueOf(body.get("ledgerSpace")), ids,
				!Boolean.FALSE.equals(body.get("mineOnly")), body.get("major") == null ? "" : String.valueOf(body.get("major")));
	}

	private static TripPart partOf(String path) {
		return TripPart.fromPath(path).orElseThrow(() -> new NotFound("not found"));
	}
}
