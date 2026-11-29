package com.nameless0422.MenuPick.domain.history;

import com.nameless0422.MenuPick.common.dto.ApiResponse;
import com.nameless0422.MenuPick.domain.history.dto.HistoryRequest;
import com.nameless0422.MenuPick.domain.history.dto.HistoryResponse;
import com.nameless0422.MenuPick.domain.restaurant.dto.RestaurantRequest;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Size;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.*;

@Validated
@RestController
@RequestMapping("/api/v1/history")
@RequiredArgsConstructor
public class HistoryController {

    private final HistoryService historyService;
    private final HistoryPlaceService historyPlaceService;
    private final EatingSummaryService eatingSummaryService;
    private final HistoryExportService historyExportService;
    private final WeeklyRecapService weeklyRecapService;

    @GetMapping("/export")
    public ResponseEntity<byte[]> export(
            @AuthenticationPrincipal Long userId,
            @RequestParam(required = false) @Min(1) @Max(3650) Integer days,
            @RequestParam(required = false) Boolean visited,
            @RequestParam(required = false) @Size(max = 100) String keyword) {
        var file = historyExportService.export(userId, days, visited, keyword);
        return ResponseEntity.ok().contentType(MediaType.parseMediaType("text/csv;charset=UTF-8"))
                .cacheControl(CacheControl.noStore())
                .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(file.filename()).build().toString())
                .body(file.content());
    }

    /** 추천 없이 먹은 끼니를 남긴다. 근거는 D-081. */
    @PostMapping
    public ResponseEntity<ApiResponse<HistoryResponse.HistorySummary>> createManualMeal(
            @AuthenticationPrincipal Long userId,
            @Valid @RequestBody HistoryRequest.ManualMealRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(ApiResponse.ok(historyService.createManualMeal(userId, request)));
    }

    @GetMapping("/{historyId}/memo")
    public ResponseEntity<ApiResponse<HistoryResponse.MemoResponse>> getMemo(
            @AuthenticationPrincipal Long userId, @PathVariable Long historyId) {
        return ResponseEntity.ok(ApiResponse.ok(historyService.getMemo(userId, historyId)));
    }

    @GetMapping("/{historyId}/visit-time")
    public ResponseEntity<ApiResponse<HistoryResponse.VisitTimeResponse>> getVisitTime(
            @AuthenticationPrincipal Long userId, @PathVariable Long historyId) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(historyService.getVisitTime(userId, historyId)));
    }

    @PutMapping("/{historyId}/visit-time")
    public ResponseEntity<ApiResponse<HistoryResponse.VisitTimeResponse>> updateVisitTime(
            @AuthenticationPrincipal Long userId, @PathVariable Long historyId,
            @Valid @RequestBody HistoryRequest.VisitTimeRequest request) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(historyService.updateVisitTime(userId, historyId, request)));
    }

    @PutMapping("/{historyId}/memo")
    public ResponseEntity<ApiResponse<HistoryResponse.MemoResponse>> updateMemo(
            @AuthenticationPrincipal Long userId, @PathVariable Long historyId,
            @Valid @RequestBody HistoryRequest.MemoRequest request) {
        return ResponseEntity.ok(ApiResponse.ok(historyService.updateMemo(userId, historyId, request)));
    }

    @GetMapping
    public ResponseEntity<ApiResponse<HistoryResponse.HistoryListResponse>> getHistories(
            @AuthenticationPrincipal Long userId,
            @RequestParam(required = false) Long cursor,
            @RequestParam(required = false) @Min(value = 1, message = "days는 1 이상이어야 합니다.") Integer days,
            @RequestParam(required = false) Boolean visited,
            @RequestParam(required = false) @Size(max = 100, message = "검색어는 100자 이하여야 합니다.") String keyword,
            @RequestParam(defaultValue = "20") @Min(1) @Max(100) int size) {
        return ResponseEntity.ok(ApiResponse.ok(historyService.getHistories(userId, cursor, days, visited, size, keyword)));
    }

    /**
     * 내 식사 기록 요약. {@code days}는 생략하거나 범위를 벗어나면 기본 30일로 되돌린다 —
     * 근거는 {@link EatingSummaryService#normalizeDays}. 그래서 여기에는 {@code @Min} 검증이 없다.
     */
    @GetMapping("/summary")
    public ResponseEntity<ApiResponse<HistoryResponse.EatingSummaryResponse>> getEatingSummary(
            @AuthenticationPrincipal Long userId,
            @RequestParam(required = false) Integer days) {
        return ResponseEntity.ok(ApiResponse.ok(eatingSummaryService.summarize(userId, days)));
    }

    /** 이번 주(월~오늘)와 지난주(월~일)의 먹은 기록. 근거는 {@link WeeklyRecapService}. */
    @GetMapping("/weekly")
    public ResponseEntity<ApiResponse<HistoryResponse.WeeklyRecapResponse>> getWeeklyRecap(
            @AuthenticationPrincipal Long userId) {
        return ResponseEntity.ok(ApiResponse.ok(weeklyRecapService.recap(userId)));
    }

    @GetMapping("/calendar")
    public ResponseEntity<ApiResponse<HistoryResponse.VisitCalendarResponse>> getVisitCalendar(
            @AuthenticationPrincipal Long userId,
            @RequestParam(required = false) String month) {
        return ResponseEntity.ok(ApiResponse.ok(historyService.getVisitCalendar(userId, month)));
    }

    @PatchMapping("/{historyId}/visit")
    public ResponseEntity<ApiResponse<Void>> markVisited(
            @AuthenticationPrincipal Long userId,
            @PathVariable Long historyId,
            @RequestBody(required = false) HistoryRequest.VisitRequest request) {
        historyService.markVisited(userId, historyId,
                request != null ? request.restaurantId() : null);
        return ResponseEntity.ok(ApiResponse.ok(null));
    }

    @DeleteMapping("/{historyId}/visit")
    public ResponseEntity<ApiResponse<Void>> unmarkVisited(
            @AuthenticationPrincipal Long userId,
            @PathVariable Long historyId) {
        historyService.unmarkVisited(userId, historyId);
        return ResponseEntity.ok(ApiResponse.ok(null));
    }

    /**
     * 뽑은 메뉴를 먹으러 갈 식당을 주변 검색 결과에서 고른다. 식당 저장·메뉴 연결·기록을
     * 한 번에 한다 — 근거는 {@link HistoryPlaceService}. 본문은 식당 저장 요청과 같은 모양이고
     * {@code kakaoPlaceId}가 반드시 있어야 한다.
     */
    @PostMapping("/{historyId}/place")
    public ResponseEntity<ApiResponse<HistoryResponse.PlaceChoiceResponse>> choosePlace(
            @AuthenticationPrincipal Long userId,
            @PathVariable Long historyId,
            @Valid @RequestBody RestaurantRequest.Create request) {
        return ResponseEntity.ok(ApiResponse.ok(
                historyPlaceService.choosePlace(userId, historyId, request)));
    }

    @PatchMapping("/{historyId}/feedback")
    public ResponseEntity<ApiResponse<Void>> recordFeedback(
            @AuthenticationPrincipal Long userId,
            @PathVariable Long historyId,
            @Valid @RequestBody HistoryRequest.FeedbackRequest request) {
        historyService.recordFeedback(userId, historyId, request.feedback());
        return ResponseEntity.ok(ApiResponse.ok(null));
    }

    @DeleteMapping("/{historyId}")
    public ResponseEntity<ApiResponse<Void>> deleteHistory(
            @AuthenticationPrincipal Long userId,
            @PathVariable Long historyId) {
        historyService.deleteHistory(userId, historyId);
        return ResponseEntity.ok(ApiResponse.ok(null));
    }
}
