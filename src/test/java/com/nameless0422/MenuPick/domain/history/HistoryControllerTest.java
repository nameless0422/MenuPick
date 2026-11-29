package com.nameless0422.MenuPick.domain.history;

import com.nameless0422.MenuPick.common.exception.BusinessException;
import com.nameless0422.MenuPick.common.exception.ErrorCode;
import com.nameless0422.MenuPick.domain.history.dto.HistoryResponse;
import com.nameless0422.MenuPick.support.AbstractControllerTest;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

import java.time.LocalDateTime;
import java.time.YearMonth;
import java.util.List;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.verify;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@WebMvcTest(HistoryController.class)
class HistoryControllerTest extends AbstractControllerTest {
    @Test void visitTimeReturnsBoundsAndUpdatedVersion() throws Exception {
        var at = LocalDateTime.of(2026, 10, 20, 12, 0);
        var data = new HistoryResponse.VisitTimeResponse(5L, at, at.toLocalDate().atStartOfDay(), at, 3L);
        given(historyService.getVisitTime(1L, 5L)).willReturn(data);
        given(historyService.updateVisitTime(eq(1L), eq(5L), any())).willReturn(data);
        mockMvc.perform(get("/api/v1/history/5/visit-time").with(authentication(AUTH)))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$.data.version").value(3));
        mockMvc.perform(put("/api/v1/history/5/visit-time").with(authentication(AUTH))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"visitedAt\":\"2026-10-20T12:00:00\",\"version\":2}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data.visitedAt").value("2026-10-20T12:00:00"));
    }

    @Test void visitTimeRequiresAuthenticationAndNonnegativeVersionAndTime() throws Exception {
        mockMvc.perform(get("/api/v1/history/5/visit-time")).andExpect(status().isUnauthorized());
        mockMvc.perform(put("/api/v1/history/5/visit-time").contentType(MediaType.APPLICATION_JSON)
                .content("{}" )).andExpect(status().isUnauthorized());
        for (String body : List.of("{}", "{\"visitedAt\":\"2026-10-20T12:00:00\"}",
                "{\"visitedAt\":\"2026-10-20T12:00:00\",\"version\":-1}", "{\"visitedAt\":\"bad\",\"version\":0}",
                "{\"visitedAt\":\"2026-02-30T12:00:00\",\"version\":0}",
                "{\"visitedAt\":\"2026-10-20T12:00:00Z\",\"version\":0}",
                "{\"visitedAt\":\"2026-10-20T12:00:00+09:00\",\"version\":0}")) {
            mockMvc.perform(put("/api/v1/history/5/visit-time").with(authentication(AUTH))
                            .contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isBadRequest());
        }
        verify(historyService, never()).updateVisitTime(any(), any(), any());
    }

    @Test void manualMealIsCreatedWithStrictTimeAndOptionalSlot() throws Exception {
        var at = LocalDateTime.of(2026, 10, 20, 12, 30);
        var created = new HistoryResponse.HistorySummary(9L, 3L, "김밥", null, true, at, at, null, List.of(), null,
                HistorySource.MANUAL, MealSlot.LUNCH);
        given(historyService.createManualMeal(eq(1L), any())).willReturn(created);
        mockMvc.perform(post("/api/v1/history").with(authentication(AUTH))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"menuId\":3,\"eatenAt\":\"2026-10-20T12:30:00\",\"mealSlot\":\"LUNCH\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.data.source").value("MANUAL"))
                .andExpect(jsonPath("$.data.mealSlot").value("LUNCH"))
                .andExpect(jsonPath("$.data.isVisited").value(true));
    }

    @Test void manualMealRejectsMissingFieldsZonedTimesAndUnknownSlots() throws Exception {
        mockMvc.perform(post("/api/v1/history").contentType(MediaType.APPLICATION_JSON)
                .content("{\"menuId\":3,\"eatenAt\":\"2026-10-20T12:30:00\"}")).andExpect(status().isUnauthorized());
        for (String body : List.of("{}", "{\"menuId\":3}", "{\"eatenAt\":\"2026-10-20T12:30:00\"}",
                "{\"menuId\":3,\"eatenAt\":\"2026-10-20T12:30:00Z\"}",
                "{\"menuId\":3,\"eatenAt\":\"2026-02-30T12:30:00\"}",
                "{\"menuId\":3,\"eatenAt\":\"2026-10-20T12:30:00\",\"mealSlot\":\"BRUNCH\"}",
                "{\"menuId\":3,\"eatenAt\":\"2026-10-20T12:30:00\",\"memo\":\"" + "가".repeat(501) + "\"}")) {
            mockMvc.perform(post("/api/v1/history").with(authentication(AUTH))
                    .contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isBadRequest());
        }
        verify(historyService, never()).createManualMeal(any(), any());
    }

    @MockitoBean private HistoryService historyService;
    @MockitoBean private HistoryPlaceService historyPlaceService;
    @MockitoBean private EatingSummaryService eatingSummaryService;
    @MockitoBean private HistoryExportService historyExportService;
    @MockitoBean private WeeklyRecapService weeklyRecapService;

    @Test void exportsAnAttachmentWithoutCaching() throws Exception {
        byte[] csv = "\uFEFF메뉴\r\n국수\r\n".getBytes(java.nio.charset.StandardCharsets.UTF_8);
        given(historyExportService.export(1L, 30, true, "국수"))
                .willReturn(new HistoryExportService.ExportFile("menupick-history-2026-10-16.csv", csv));
        mockMvc.perform(get("/api/v1/history/export").with(authentication(AUTH))
                        .param("days", "30").param("visited", "true").param("keyword", "국수"))
                .andExpect(status().isOk())
                .andExpect(content().contentType("text/csv;charset=UTF-8"))
                .andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(header().string("Content-Disposition", "attachment; filename=\"menupick-history-2026-10-16.csv\""))
                .andExpect(content().bytes(csv));
    }

    @Test void exportRequiresAuthenticationAndValidatesFilters() throws Exception {
        mockMvc.perform(get("/api/v1/history/export")).andExpect(status().isUnauthorized());
        for (String days : List.of("0", "-1", "3651")) {
            mockMvc.perform(get("/api/v1/history/export").with(authentication(AUTH)).param("days", days))
                    .andExpect(status().isBadRequest());
        }
        mockMvc.perform(get("/api/v1/history/export").with(authentication(AUTH)).param("keyword", "가".repeat(101)))
                .andExpect(status().isBadRequest());
        mockMvc.perform(get("/api/v1/history/export").with(authentication(AUTH)).param("visited", "invalid"))
                .andExpect(status().isBadRequest());
        verify(historyExportService, never()).export(any(), any(), any(), any());
    }

    @Test void exportLimitIsAJsonErrorInsteadOfACsvFile() throws Exception {
        given(historyExportService.export(1L, null, null, null))
                .willThrow(new BusinessException(ErrorCode.HISTORY_EXPORT_LIMIT_EXCEEDED));
        mockMvc.perform(get("/api/v1/history/export").with(authentication(AUTH)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.errorCode").value("HISTORY_EXPORT_LIMIT_EXCEEDED"))
                .andExpect(header().doesNotExist("Content-Disposition"));
    }

    @Test void getMemo_returnsTextAndVersion() throws Exception {
        given(historyService.getMemo(1L, 5L)).willReturn(new HistoryResponse.MemoResponse(5L, "덜 맵게", 3L));
        mockMvc.perform(get("/api/v1/history/5/memo").with(authentication(AUTH)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data.memo").value("덜 맵게"))
                .andExpect(jsonPath("$.data.version").value(3));
    }

    @Test void updateMemo_accepts500CharactersAndReturnsNewVersion() throws Exception {
        String memo = "가".repeat(500);
        given(historyService.updateMemo(eq(1L), eq(5L), any()))
                .willReturn(new HistoryResponse.MemoResponse(5L, memo, 1L));
        mockMvc.perform(put("/api/v1/history/5/memo").with(authentication(AUTH))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"memo\":\"" + memo + "\",\"version\":0}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data.memo").value(memo))
                .andExpect(jsonPath("$.data.version").value(1));
        verify(historyService).updateMemo(1L, 5L, new com.nameless0422.MenuPick.domain.history.dto.HistoryRequest.MemoRequest(memo, 0L));
    }

    static java.util.stream.Stream<String> invalidMemoBodies() {
        return java.util.stream.Stream.of(
                "{\"memo\":\"x\"}", "{\"memo\":\"x\",\"version\":null}",
                "{\"memo\":\"x\",\"version\":-1}",
                "{\"memo\":\"" + "가".repeat(501) + "\",\"version\":0}");
    }

    @ParameterizedTest @MethodSource("invalidMemoBodies")
    void updateMemo_rejectsInvalidBody(String body) throws Exception {
        mockMvc.perform(put("/api/v1/history/5/memo").with(authentication(AUTH))
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isBadRequest());
        verify(historyService, never()).updateMemo(any(), any(), any());
    }

    @Test void memoEndpoints_requireAuthentication() throws Exception {
        mockMvc.perform(get("/api/v1/history/5/memo")).andExpect(status().isUnauthorized());
        mockMvc.perform(put("/api/v1/history/5/memo").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"memo\":\"x\",\"version\":0}")).andExpect(status().isUnauthorized());
    }

    @Test void updateMemo_returnsConflict() throws Exception {
        given(historyService.updateMemo(eq(1L), eq(5L), any()))
                .willThrow(new BusinessException(com.nameless0422.MenuPick.common.exception.ErrorCode.CONCURRENT_MODIFICATION));
        mockMvc.perform(put("/api/v1/history/5/memo").with(authentication(AUTH))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"memo\":\"x\",\"version\":0}"))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.errorCode").value("CONCURRENT_MODIFICATION"));
    }

    private static final String PLACE_BODY = """
            {"name":"할매김치찌개","address":"서울 중구 세종대로 110","phone":"02-123-4567",
             "latitude":37.5665,"longitude":126.978,
             "naverUrl":"https://place.map.kakao.com/1","kakaoPlaceId":"1"}
            """;

    @Test
    void getHistories_searchKeepsOtherFilters() throws Exception {
        given(historyService.getHistories(1L, 42L, 30, true, 10, "회관"))
                .willReturn(new HistoryResponse.HistoryListResponse(List.of(), null, false));
        mockMvc.perform(get("/api/v1/history").with(authentication(AUTH))
                        .param("cursor", "42").param("days", "30").param("visited", "true")
                        .param("size", "10").param("keyword", "회관"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data.histories").isEmpty());
        verify(historyService).getHistories(1L, 42L, 30, true, 10, "회관");
    }

    @Test
    void getHistories_searchRejectsLongKeyword() throws Exception {
        mockMvc.perform(get("/api/v1/history").with(authentication(AUTH)).param("keyword", "가".repeat(101)))
                .andExpect(status().isBadRequest());
        verify(historyService, never()).getHistories(any(), any(), any(), any(), org.mockito.ArgumentMatchers.anyInt(), any());
    }

    @Test
    void getHistories_searchAccepts100Characters() throws Exception {
        String keyword = "가".repeat(100);
        given(historyService.getHistories(1L, null, null, null, 20, keyword))
                .willReturn(new HistoryResponse.HistoryListResponse(List.of(), null, false));
        mockMvc.perform(get("/api/v1/history").with(authentication(AUTH)).param("keyword", keyword))
                .andExpect(status().isOk());
    }

    @Test
    void getHistories_searchRequiresAuthentication() throws Exception {
        mockMvc.perform(get("/api/v1/history").param("keyword", "회관")).andExpect(status().isUnauthorized());
    }

    @Test
    @DisplayName("DELETE /api/v1/history/{id}/visit - 방문 취소")
    void unmarkVisited_success() throws Exception {
        mockMvc.perform(delete("/api/v1/history/5/visit").with(authentication(AUTH)))
                .andExpect(status().isOk());
        verify(historyService).unmarkVisited(1L, 5L);
    }

    @Test
    @DisplayName("DELETE /api/v1/history/{id}/visit - 미인증 401")
    void unmarkVisited_unauthorized() throws Exception {
        mockMvc.perform(delete("/api/v1/history/5/visit"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    @DisplayName("POST /api/v1/history/{id}/place - 고른 식당과 새로 생긴 것을 알려준다")
    void choosePlace_success() throws Exception {
        given(historyPlaceService.choosePlace(eq(1L), eq(5L), any()))
                .willReturn(new HistoryResponse.PlaceChoiceResponse(9L, "할매김치찌개", true, true));

        mockMvc.perform(post("/api/v1/history/5/place").with(authentication(AUTH))
                        .contentType(MediaType.APPLICATION_JSON).content(PLACE_BODY))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.restaurantId").value(9))
                .andExpect(jsonPath("$.data.restaurantCreated").value(true))
                .andExpect(jsonPath("$.data.linkCreated").value(true));
    }

    /** 식당 저장과 같은 검증을 탄다 — javascript: 링크가 이 경로로 새어 들어오면 안 된다. */
    @Test
    @DisplayName("POST /api/v1/history/{id}/place - 식당 저장과 같은 검증으로 400")
    void choosePlace_invalidBody() throws Exception {
        String unsafe = PLACE_BODY.replace("https://place.map.kakao.com/1", "javascript:alert(1)");

        mockMvc.perform(post("/api/v1/history/5/place").with(authentication(AUTH))
                        .contentType(MediaType.APPLICATION_JSON).content(unsafe))
                .andExpect(status().isBadRequest());
        verify(historyPlaceService, never()).choosePlace(any(), any(), any());
    }

    @Test
    @DisplayName("POST /api/v1/history/{id}/place - 미인증 시 401")
    void choosePlace_unauthorized() throws Exception {
        mockMvc.perform(post("/api/v1/history/5/place")
                        .contentType(MediaType.APPLICATION_JSON).content(PLACE_BODY))
                .andExpect(status().isUnauthorized());
    }

    @Test
    @DisplayName("GET /api/v1/history/calendar - 월별 방문 기록 조회")
    void getVisitCalendar_success() throws Exception {
        var response = new HistoryResponse.VisitCalendarResponse(YearMonth.of(2026, 1), List.of(
                new HistoryResponse.VisitCalendarEntry(7L, "김치찌개", null,
                        LocalDateTime.of(2026, 1, 3, 12, 0))), false);
        given(historyService.getVisitCalendar(1L, "2026-01")).willReturn(response);

        mockMvc.perform(get("/api/v1/history/calendar").with(authentication(AUTH)).param("month", "2026-01"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.month").value("2026-01"))
                .andExpect(jsonPath("$.data.entries[0].id").value(7))
                .andExpect(jsonPath("$.data.entries[0].menuName").value("김치찌개"))
                .andExpect(jsonPath("$.data.entries[0].restaurantName").doesNotExist())
                .andExpect(jsonPath("$.data.truncated").value(false));
    }

    @Test
    @DisplayName("GET /api/v1/history/calendar - month 생략 전달")
    void getVisitCalendar_defaultMonth() throws Exception {
        given(historyService.getVisitCalendar(1L, null)).willReturn(
                new HistoryResponse.VisitCalendarResponse(YearMonth.of(2026, 1), List.of(), false));
        mockMvc.perform(get("/api/v1/history/calendar").with(authentication(AUTH)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data.month").value("2026-01"));
        verify(historyService).getVisitCalendar(1L, null);
    }

    @Test
    @DisplayName("GET /api/v1/history/calendar - 형식 오류와 미래 월은 400")
    void getVisitCalendar_invalidMonth() throws Exception {
        given(historyService.getVisitCalendar(1L, "2026-1"))
                .willThrow(new BusinessException(ErrorCode.INVALID_INPUT));
        given(historyService.getVisitCalendar(1L, "2027-01"))
                .willThrow(new BusinessException(ErrorCode.INVALID_INPUT));
        mockMvc.perform(get("/api/v1/history/calendar").with(authentication(AUTH)).param("month", "2026-1"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.errorCode").value("INVALID_INPUT"));
        mockMvc.perform(get("/api/v1/history/calendar").with(authentication(AUTH)).param("month", "2027-01"))
                .andExpect(status().isBadRequest());
    }

    @Test
    @DisplayName("GET /api/v1/history/calendar - 미인증 시 401")
    void getVisitCalendar_unauthorized() throws Exception {
        mockMvc.perform(get("/api/v1/history/calendar")).andExpect(status().isUnauthorized());
    }

    @Test
    @DisplayName("GET /api/v1/history/summary - 픽 수·먹은 수와 목록들을 준다")
    void getEatingSummary() throws Exception {
        given(eatingSummaryService.summarize(1L, null)).willReturn(
                new HistoryResponse.EatingSummaryResponse(30, 12, 5,
                        List.of(new HistoryResponse.LabelCount("한식", 4)),
                        List.of(new HistoryResponse.LabelCount("김치찌개", 3)),
                        List.of(new HistoryResponse.ForgottenMenu(9L, "제육볶음", null))));

        mockMvc.perform(get("/api/v1/history/summary").with(authentication(AUTH)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.periodDays").value(30))
                .andExpect(jsonPath("$.data.picks").value(12))
                .andExpect(jsonPath("$.data.eaten").value(5))
                .andExpect(jsonPath("$.data.categories[0].label").value("한식"))
                .andExpect(jsonPath("$.data.menus[0].count").value(3))
                .andExpect(jsonPath("$.data.forgottenMenus[0].name").value("제육볶음"))
                // 한 번도 안 뽑힌 메뉴는 시각을 지어내지 않는다.
                .andExpect(jsonPath("$.data.forgottenMenus[0].lastPickedAt").doesNotExist());
    }

    /** 범위를 벗어난 days는 400이 아니라 기본값으로 되돌린다 — 서비스가 판정한다. */
    @Test
    @DisplayName("GET /api/v1/history/summary - days를 그대로 서비스에 넘긴다")
    void getEatingSummary_passesDays() throws Exception {
        given(eatingSummaryService.summarize(1L, 99999)).willReturn(
                new HistoryResponse.EatingSummaryResponse(30, 0, 0, List.of(), List.of(), List.of()));

        mockMvc.perform(get("/api/v1/history/summary").with(authentication(AUTH)).param("days", "99999"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.periodDays").value(30));
    }

    @Test
    @DisplayName("GET /api/v1/history/weekly - 이번 주와 지난주를 준다, 대표 메뉴가 없으면 비운다")
    void getWeeklyRecap() throws Exception {
        given(weeklyRecapService.recap(1L)).willReturn(new HistoryResponse.WeeklyRecapResponse(
                java.time.LocalDate.of(2026, 11, 23), java.time.LocalDate.of(2026, 11, 26),
                new HistoryResponse.WeekStats(3, 2, List.of(new HistoryResponse.LabelCount("한식", 2)),
                        new HistoryResponse.LabelCount("김치찌개", 2)),
                new HistoryResponse.WeekStats(1, 1, List.of(), null)));

        mockMvc.perform(get("/api/v1/history/weekly").with(authentication(AUTH)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.weekStart").value("2026-11-23"))
                .andExpect(jsonPath("$.data.today").value("2026-11-26"))
                .andExpect(jsonPath("$.data.thisWeek.eaten").value(3))
                .andExpect(jsonPath("$.data.thisWeek.categories[0].label").value("한식"))
                .andExpect(jsonPath("$.data.thisWeek.topMenu.label").value("김치찌개"))
                .andExpect(jsonPath("$.data.lastWeek.topMenu").doesNotExist());
    }

    @Test
    @DisplayName("GET /api/v1/history/weekly - 미인증 시 401")
    void getWeeklyRecap_unauthorized() throws Exception {
        mockMvc.perform(get("/api/v1/history/weekly")).andExpect(status().isUnauthorized());
    }

    @Test
    @DisplayName("GET /api/v1/history/summary - 미인증 시 401")
    void getEatingSummary_unauthorized() throws Exception {
        mockMvc.perform(get("/api/v1/history/summary")).andExpect(status().isUnauthorized());
    }

    @Test
    @DisplayName("GET /api/v1/history - 히스토리 목록 조회 성공")
    void getHistories_success() throws Exception {
        var summary = new HistoryResponse.HistorySummary(
                1L, 7L, "김치찌개", "맛집A", false,
                LocalDateTime.of(2026, 6, 28, 12, 0), null, RecommendationFeedback.ACCEPTED,
                List.of(new HistoryResponse.FilterCondition("CATEGORY", "한식")), null);
        var response = new HistoryResponse.HistoryListResponse(List.of(summary), null, false);

        given(historyService.getHistories(1L, null, null, null, 20, null)).willReturn(response);

        mockMvc.perform(get("/api/v1/history")
                        .with(authentication(AUTH)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.histories[0].menuId").value(7))
                .andExpect(jsonPath("$.data.histories[0].menuName").value("김치찌개"))
                .andExpect(jsonPath("$.data.histories[0].recommendationFeedback").value("ACCEPTED"))
                .andExpect(jsonPath("$.data.histories[0].filterConditions[0].filterType").value("CATEGORY"))
                .andExpect(jsonPath("$.data.hasNext").value(false));
    }

    @Test
    @DisplayName("GET /api/v1/history - 미인증 시 401")
    void getHistories_unauthorized() throws Exception {
        mockMvc.perform(get("/api/v1/history"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    @DisplayName("GET /api/v1/history - 방문 상태와 커서를 함께 전달한다")
    void getHistories_withVisitFilter() throws Exception {
        mockMvc.perform(get("/api/v1/history").with(authentication(AUTH))
                        .param("cursor", "42").param("visited", "false"))
                .andExpect(status().isOk());
        verify(historyService).getHistories(1L, 42L, null, false, 20, null);
    }

    @Test
    @DisplayName("GET /api/v1/history - days 파라미터 전달")
    void getHistories_withDays() throws Exception {
        var response = new HistoryResponse.HistoryListResponse(List.of(), null, false);
        given(historyService.getHistories(1L, null, 30, null, 10, null)).willReturn(response);

        mockMvc.perform(get("/api/v1/history")
                        .with(authentication(AUTH))
                        .param("days", "30")
                        .param("size", "10"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.histories").isEmpty());
    }

    @Test
    @DisplayName("GET /api/v1/history - days=0이면 400 (@Min(1))")
    void getHistories_daysZero_badRequest() throws Exception {
        mockMvc.perform(get("/api/v1/history")
                        .with(authentication(AUTH))
                        .param("days", "0"))
                .andExpect(status().isBadRequest());
    }

    @Test
    @DisplayName("GET /api/v1/history - days가 음수면 400 (@Min(1))")
    void getHistories_daysNegative_badRequest() throws Exception {
        mockMvc.perform(get("/api/v1/history")
                        .with(authentication(AUTH))
                        .param("days", "-1"))
                .andExpect(status().isBadRequest());
    }

    @Test
    @DisplayName("PATCH /api/v1/history/{id}/visit - 방문 처리 성공 (바디 없음)")
    void markVisited_success() throws Exception {
        mockMvc.perform(patch("/api/v1/history/1/visit")
                        .with(authentication(AUTH)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true));

        verify(historyService).markVisited(1L, 1L, null);
    }

    @Test
    @DisplayName("PATCH /api/v1/history/{id}/visit - restaurantId 바디 전달")
    void markVisited_withRestaurantId() throws Exception {
        mockMvc.perform(patch("/api/v1/history/1/visit")
                        .with(authentication(AUTH))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"restaurantId\": 5}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true));

        verify(historyService).markVisited(1L, 1L, 5L);
    }

    @Test
    @DisplayName("PATCH /api/v1/history/{id}/visit - 미존재 시 404")
    void markVisited_notFound() throws Exception {
        doThrow(new BusinessException(ErrorCode.HISTORY_NOT_FOUND))
                .when(historyService).markVisited(1L, 99L, null);

        mockMvc.perform(patch("/api/v1/history/99/visit")
                        .with(authentication(AUTH)))
                .andExpect(status().isNotFound());
    }

    @Test
    @DisplayName("PATCH /api/v1/history/{id}/feedback - 픽 피드백 기록")
    void recordFeedback_success() throws Exception {
        mockMvc.perform(patch("/api/v1/history/1/feedback")
                        .with(authentication(AUTH))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"feedback\":\"REJECTED\"}"))
                .andExpect(status().isOk());

        verify(historyService).recordFeedback(1L, 1L, RecommendationFeedback.REJECTED);
    }

    @Test
    @DisplayName("PATCH /api/v1/history/{id}/feedback - 잘못된 값은 400")
    void recordFeedback_invalidValue() throws Exception {
        mockMvc.perform(patch("/api/v1/history/1/feedback")
                        .with(authentication(AUTH))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"feedback\":\"MAYBE\"}"))
                .andExpect(status().isBadRequest());
    }

    @Test
    @DisplayName("DELETE /api/v1/history/{id} - 삭제 성공")
    void deleteHistory_success() throws Exception {
        mockMvc.perform(delete("/api/v1/history/1")
                        .with(authentication(AUTH)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true));

        verify(historyService).deleteHistory(1L, 1L);
    }

    @Test
    @DisplayName("DELETE /api/v1/history/{id} - 미인증 시 401")
    void deleteHistory_unauthorized() throws Exception {
        mockMvc.perform(delete("/api/v1/history/1"))
                .andExpect(status().isUnauthorized());
    }
}
