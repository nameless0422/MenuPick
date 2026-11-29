package com.nameless0422.MenuPick.domain.history;

import com.nameless0422.MenuPick.common.config.JpaConfig;
import com.nameless0422.MenuPick.domain.history.dto.HistoryResponse;
import com.nameless0422.MenuPick.domain.menu.Menu;
import com.nameless0422.MenuPick.domain.menu.MenuRepository;
import com.nameless0422.MenuPick.domain.user.User;
import com.nameless0422.MenuPick.domain.user.UserRepository;
import com.nameless0422.MenuPick.support.AbstractIntegrationTest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.jdbc.test.autoconfigure.AutoConfigureTestDatabase;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.ActiveProfiles;

import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;

/**
 * 주간 돌아보기. 주의 경계(월요일 0시)와 카테고리 조인으로 늘어난 행이 틀리기 쉬운 곳이다.
 */
@DataJpaTest
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
@Import(JpaConfig.class)
@ActiveProfiles("integration")
class WeeklyRecapServiceTest extends AbstractIntegrationTest {

    private static final ZoneId KST = ZoneId.of("Asia/Seoul");
    /** 2026-11-26(목) 12:00. 이번 주는 11-23(월)부터, 지난주는 11-16(월)~11-22(일). */
    private static final LocalDateTime NOW = LocalDateTime.of(2026, 11, 26, 12, 0);
    private static final LocalDateTime THIS_MONDAY = LocalDateTime.of(2026, 11, 23, 0, 0);

    @Autowired private HistoryRepository historyRepository;
    @Autowired private MenuRepository menuRepository;
    @Autowired private UserRepository userRepository;

    private WeeklyRecapService service;
    private User user;
    private int seq;

    @BeforeEach
    void setUp() {
        service = new WeeklyRecapService(historyRepository, Clock.fixed(NOW.atZone(KST).toInstant(), KST));
        user = newUser();
    }

    private User newUser() {
        seq++;
        return userRepository.save(User.builder()
                .email("weekly" + seq + "@example.com").nickname("weekly" + seq).build());
    }

    private Menu menu(User owner, String name, String... categories) {
        Menu menu = Menu.builder().user(owner).name(name).build();
        for (String category : categories) menu.addCategory(category);
        return menuRepository.save(menu);
    }

    private History pick(User owner, Menu menu, LocalDateTime at) {
        return historyRepository.save(History.builder().user(owner).menu(menu).recommendedAt(at).build());
    }

    private void visited(User owner, Menu menu, LocalDateTime at) {
        History history = pick(owner, menu, at);
        history.markVisited(at.plusHours(1));
        historyRepository.save(history);
    }

    private void accepted(User owner, Menu menu, LocalDateTime at) {
        History history = pick(owner, menu, at);
        history.recordFeedback(RecommendationFeedback.ACCEPTED);
        historyRepository.save(history);
    }

    @Test
    @DisplayName("월요일 0시를 경계로 이번 주와 지난주를 나눈다")
    void splitsAtMondayMidnight() {
        Menu kimchi = menu(user, "김치찌개", "한식");
        visited(user, kimchi, THIS_MONDAY);                  // 이번 주 첫 순간
        visited(user, kimchi, THIS_MONDAY.minusMinutes(1));  // 지난주 일요일 23:59
        visited(user, kimchi, THIS_MONDAY.minusWeeks(1));    // 지난주 첫 순간
        visited(user, kimchi, THIS_MONDAY.minusWeeks(1).minusMinutes(1)); // 지지난주 — 세지 않음

        HistoryResponse.WeeklyRecapResponse result = service.recap(user.getId());

        assertThat(result.weekStart()).isEqualTo(LocalDate.of(2026, 11, 23));
        assertThat(result.today()).isEqualTo(LocalDate.of(2026, 11, 26));
        assertThat(result.thisWeek().eaten()).isEqualTo(1);
        assertThat(result.lastWeek().eaten()).isEqualTo(2);
    }

    @Test
    @DisplayName("방문·수락만 먹은 것으로 세고, 뽑기만 한 것과 남의 기록은 세지 않는다")
    void countsOnlyMyEaten() {
        Menu kimchi = menu(user, "김치찌개", "한식");
        visited(user, kimchi, NOW.minusDays(1));
        accepted(user, kimchi, NOW.minusDays(2));
        pick(user, kimchi, NOW.minusHours(1));
        User other = newUser();
        visited(other, menu(other, "남의 메뉴", "양식"), NOW.minusDays(1));

        HistoryResponse.WeekStats week = service.recap(user.getId()).thisWeek();

        assertThat(week.eaten()).isEqualTo(2);
        assertThat(week.categories()).extracting("label", "count").containsExactly(tuple("한식", 2L));
    }

    @Test
    @DisplayName("카테고리가 여럿인 메뉴도 한 끼로 센다 — 카테고리는 각각 한 번씩 오른다")
    void multiCategoryMenuCountsOnce() {
        Menu bibim = menu(user, "비빔밥", "한식", "밥");
        Menu salad = menu(user, "샐러드");  // 카테고리 없음 — 먹은 수에서 빠지면 안 된다
        visited(user, bibim, NOW.minusDays(1));
        visited(user, bibim, NOW.minusDays(2));
        visited(user, salad, NOW.minusDays(1));

        HistoryResponse.WeekStats week = service.recap(user.getId()).thisWeek();

        assertThat(week.eaten()).isEqualTo(3);
        assertThat(week.menuCount()).isEqualTo(2);
        assertThat(week.categories()).extracting("label", "count")
                .containsExactly(tuple("밥", 2L), tuple("한식", 2L));
        assertThat(week.topMenu()).isEqualTo(new HistoryResponse.LabelCount("비빔밥", 2));
    }

    @Test
    @DisplayName("한 번씩만 먹은 주에는 '가장 자주 먹은 메뉴'를 지어내지 않는다")
    void noTopMenuWhenAllOnce() {
        visited(user, menu(user, "김치찌개", "한식"), NOW.minusDays(1));
        visited(user, menu(user, "라멘", "일식"), NOW.minusDays(2));

        HistoryResponse.WeekStats week = service.recap(user.getId()).thisWeek();

        assertThat(week.menuCount()).isEqualTo(2);
        assertThat(week.topMenu()).isNull();
    }

    @Test
    @DisplayName("기록이 없으면 두 주 모두 0으로 준다")
    void emptyWeeks() {
        HistoryResponse.WeeklyRecapResponse result = service.recap(user.getId());

        assertThat(result.thisWeek()).isEqualTo(new HistoryResponse.WeekStats(0, 0, java.util.List.of(), null));
        assertThat(result.lastWeek().eaten()).isZero();
    }
}
