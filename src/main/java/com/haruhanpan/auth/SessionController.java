package com.haruhanpan.auth;

import com.haruhanpan.account.AppUser;
import com.haruhanpan.account.UserRepository;
import com.haruhanpan.config.HaruProperties;
import com.haruhanpan.google.GoogleSupport;
import java.util.Map;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 로그인 여부 확인 (로그인 없이 호출 가능). 로그인 화면이 Google 버튼 표시 여부를 판단할 때도 쓴다.
 * ledger: 하루가계부 권한 (상단 앱 전환 메뉴가 하루가계부를 보일지 정할 때)
 */
@RestController
public class SessionController {

	private final GoogleSupport google;
	private final HaruProperties props;
	private final UserRepository users;

	public SessionController(GoogleSupport google, HaruProperties props, UserRepository users) {
		this.google = google;
		this.props = props;
		this.users = users;
	}

	@GetMapping("/api/session")
	public Map<String, Object> session(Authentication authentication) {
		boolean loggedIn = authentication != null && authentication.isAuthenticated()
				&& !(authentication instanceof AnonymousAuthenticationToken);
		boolean ledger = loggedIn && users.findByLogin(authentication.getName()).map(AppUser::ledger).orElse(false);
		return Map.of("auth", true, "loggedIn", loggedIn, "google", google.enabled(),
				"googleSignup", google.enabled() && props.googleOpenSignup(), "ledger", ledger);
	}
}
