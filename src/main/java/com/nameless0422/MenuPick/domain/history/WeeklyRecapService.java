package com.nameless0422.MenuPick.domain.history;

import com.nameless0422.MenuPick.domain.history.dto.HistoryResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.temporal.TemporalAdjusters;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 주간 돌아보기 — 이번 주와 지난주를 나란히 놓는다(D-096).
 *
 * <p>{@link EatingSummaryService}가 "최근 30일"을 굴러가는 창으로 본다면 여기는 <b>달력의 주</b>를
 * 본다. "이번 주에 뭘 먹었지"는 월요일에 다시 시작하는 질문이라 굴러가는 7일로는 답이 안 된다.
 *
 * <p>판정하지 않는다. "다양하게 드셨어요", "너무 한쪽이에요" 같은 말은 기준을 사용자 대신 정하는
 * 것이다. 숫자와 이름만 주고 해석은 사람에게 맡긴다.
 *
 * <p>"먹었다"의 기준과 시각은 {@link EatingSummaryService}와 같다 — 방문 또는 수락, 시각은 뽑은 시각.
 * 두 카드가 같은 화면에 있으니 기준이 다르면 숫자가 어긋나 보인다.
 */
@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class WeeklyRecapService {

    /** "가장 자주"라고 부를 최소 횟수. 한 번씩 먹은 주에 하나를 골라 부르면 우연이 이름을 얻는다. */
    static final int TOP_MENU_MIN = 2;

    private final HistoryRepository historyRepository;
    private final Clock clock;

    public HistoryResponse.WeeklyRecapResponse recap(Long userId) {
        LocalDate today = LocalDate.now(clock);
        LocalDate weekStart = today.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY));
        LocalDateTime thisStart = weekStart.atStartOfDay();
        LocalDateTime lastStart = thisStart.minusWeeks(1);

        Week last = new Week();
        Week current = new Week();
        for (HistoryRepository.EatenRow row : historyRepository.findMyEatenBetween(
                userId, lastStart, thisStart.plusWeeks(1), RecommendationFeedback.ACCEPTED)) {
            (row.getEatenAt().isBefore(thisStart) ? last : current).add(row);
        }
        return new HistoryResponse.WeeklyRecapResponse(weekStart, today, current.toStats(), last.toStats());
    }

    /** 카테고리 수만큼 늘어난 행을 기록 단위로 되돌려 센다. */
    private static final class Week {
        private final Set<Long> histories = new HashSet<>();
        /** 기록마다 한 번만 센다 — 같은 기록에 같은 카테고리가 두 번 올 일은 없지만 행 순서에 기대지 않는다. */
        private final Set<String> historyCategory = new HashSet<>();
        private final Map<String, Long> categoryCounts = new HashMap<>();
        private final Map<Long, Long> menuCounts = new HashMap<>();
        private final Map<Long, String> menuNames = new HashMap<>();

        void add(HistoryRepository.EatenRow row) {
            if (histories.add(row.getHistoryId())) {
                menuCounts.merge(row.getMenuId(), 1L, Long::sum);
                menuNames.put(row.getMenuId(), row.getMenuName());
            }
            String category = row.getCategory();
            if (category != null && historyCategory.add(row.getHistoryId() + "\u0000" + category)) {
                categoryCounts.merge(category, 1L, Long::sum);
            }
        }

        HistoryResponse.WeekStats toStats() {
            List<HistoryResponse.LabelCount> categories = categoryCounts.entrySet().stream()
                    .sorted(Map.Entry.<String, Long>comparingByValue().reversed()
                            .thenComparing(Map.Entry.comparingByKey()))
                    .map(e -> new HistoryResponse.LabelCount(e.getKey(), e.getValue()))
                    .toList();

            // 횟수가 같으면 이름순 — 응답이 매번 같아야 화면이 깜빡이지 않는다.
            HistoryResponse.LabelCount top = menuCounts.entrySet().stream()
                    .filter(e -> e.getValue() >= TOP_MENU_MIN)
                    .map(e -> new HistoryResponse.LabelCount(menuNames.get(e.getKey()), e.getValue()))
                    .min(Comparator.comparingLong(HistoryResponse.LabelCount::count).reversed()
                            .thenComparing(HistoryResponse.LabelCount::label))
                    .orElse(null);

            return new HistoryResponse.WeekStats(histories.size(), menuCounts.size(), categories, top);
        }
    }
}
