import { useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  deleteHistory,
  fetchHistories,
  fetchMenuRestaurants,
  markVisited,
  MEAL_SLOT_LABELS,
  unmarkVisited,
  type HistoryFilterCondition,
  type HistorySummary,
  type MenuRestaurant,
} from "../api/history";
import { apiErrorMessage as errorMessage } from "../api/http";
import "./HistoryPage.css";
import VisitCalendar from "./VisitCalendar";
import EatingSummary from "./EatingSummary";
import WeeklyRecap from "./WeeklyRecap";
import HistoryMemo from "./HistoryMemo";
import HistoryVisitTime from "./HistoryVisitTime";
import HistoryExport from "./HistoryExport";
import ManualMealForm from "./ManualMealForm";
import NutritionSummary from "./NutritionSummary";
import { useCompactLayout } from "../a11y/useCompactLayout";
import MobileSection from "../components/MobileSection";

// "전체" 필터는 백엔드에 별도 옵션이 없어 충분히 큰 값을 넘겨 사실상 전체 기간을 조회한다.
// days를 아예 생략하면 백엔드가 7일로 대체하고(HistoryService), 0 이하는 @Min(1)에 걸려 400이다.
const DAYS_OPTIONS: { label: string; value: number }[] = [
  { label: "7일", value: 7 },
  { label: "30일", value: 30 },
  { label: "전체", value: 3650 },
];

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

// "전체"는 3650일이라 작년 기록이 그대로 섞인다. 연도를 늘 붙이면 최근 기록이 장황해지므로
// 올해가 아닐 때만 붙인다 — 그래야 "8월 21일"이 어느 해의 것인지 헷갈리지 않는다.
function formatDateTime(iso: string): string {
  const d = new Date(iso);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const year = d.getFullYear() === new Date().getFullYear() ? "" : `${d.getFullYear()}년 `;
  return `${year}${d.getMonth() + 1}월 ${d.getDate()}일 (${WEEKDAYS[d.getDay()]}) ${hh}:${mm}`;
}

function filterLabel(condition: HistoryFilterCondition): string {
  switch (condition.filterType) {
    case "CATEGORY":
      return `카테고리 ${condition.filterValue}`;
    case "TAG_INCLUDE":
      return `#${condition.filterValue}`;
    case "TAG_EXCLUDE":
      return `제외 #${condition.filterValue}`;
    case "MAX_DISTANCE":
      return `거리 ${condition.filterValue}m`;
    case "EXCLUDE_RECENT_DAYS":
      return `최근 ${condition.filterValue}일 제외`;
    case "MAX_KCAL":
      return `${condition.filterValue}kcal 이하`;
    default:
      return `${condition.filterType} ${condition.filterValue}`;
  }
}

function filterChipClass(condition: HistoryFilterCondition): string {
  if (condition.filterType === "TAG_INCLUDE") return "chip chip-tag";
  if (condition.filterType === "TAG_EXCLUDE") return "chip chip-warn";
  return "chip";
}

export default function HistoryPage() {
  const compact = useCompactLayout();
  const queryClient = useQueryClient();
  const [days, setDays] = useState(7);
  const [visited, setVisited] = useState<boolean | undefined>(undefined);
  const [searchInput, setSearchInput] = useState("");
  const [keyword, setKeyword] = useState("");
  const searchId = useId();

  const historyQuery = useInfiniteQuery({
    queryKey: ["history", days, visited, keyword],
    queryFn: ({ pageParam }) => fetchHistories(pageParam, days, 20, visited, keyword || undefined),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (last) => (last.hasNext && last.nextCursor != null ? last.nextCursor : undefined),
  });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["history"] });
    void queryClient.invalidateQueries({ queryKey: ["history-calendar"] });
  };

  const undoVisitMutation = useMutation({
    mutationFn: (id: number) => unmarkVisited(id),
    onSuccess: () => {
      (visited === true && histories.length <= 1 ? headingRef : listRef).current?.focus();
      invalidate();
    },
  });

  const histories = historyQuery.data?.pages.flatMap((page) => page.histories) ?? [];

  // 삭제를 누른 버튼은 그 <li>와 함께 사라진다 — window.confirm이 초점을 버튼으로 되돌려
  // 놓아도 결국 <body>로 떨어져, 다음 기록을 지우려면 페이지 맨 위에서 Tab을 다시 눌러
  // 내려와야 한다. 그래서 남은 목록으로 초점을 옮긴다.
  const listRef = useRef<HTMLUListElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  // <ul>과 <h1>은 목록이 refetch로 다시 그려져도 같은 요소로 남는다 — 초점을 옮기려고
  // 렌더를 한 번 더 기다릴 이유가 없어 삭제가 성공한 그 자리에서 바로 옮긴다.
  // (폼을 닫을 때 쓰는 focusAfterClose가 state와 effect를 거치는 것은 목적지인 "수정"
  //  버튼이 다시 마운트되기를 기다려야 하기 때문이고, 여기는 그럴 필요가 없다.)
  // 목적지는 "삭제된 순간"의 개수로 정한다: 남는 기록이 있으면 <ul>이
  // 그대로 있고, 마지막 하나였으면 <ul>이 곧 사라지므로 그 전에 제목으로 빠져나와야 한다.
  const focusAfterDelete = () => (histories.length <= 1 ? headingRef : listRef).current?.focus();

  // 삭제가 끝나면 그 기록은 목록에서 사라진다 — 성공 안내에 이름을 넣으려면 변이 인자에
  // 이름을 함께 실어 두는 수밖에 없다.
  const deleteMutation = useMutation({
    mutationFn: ({ id }: { id: number; label: string }) => deleteHistory(id),
    onSuccess: focusAfterDelete,
    onSettled: invalidate,
  });

  // 조사(을/를)는 받침에 따라 갈리므로 이름 뒤에 "픽 기록을"을 붙여 이름과 조사를 떼어 놓는다.
  const listAnnouncement = historyQuery.isFetchingNextPage
    ? "픽 기록을 더 불러오는 중…"
    : deleteMutation.isSuccess
      ? `'${deleteMutation.variables.label}' 픽 기록을 삭제했습니다. 픽 기록 ${histories.length}개.`
      : undoVisitMutation.isSuccess
        ? "방문 처리를 취소했습니다."
      : `${keyword ? "검색 결과 " : ""}픽 기록 ${histories.length}개`;

  const overview = <div className="history-overview">
    <MobileSection title="이번 주 돌아보기"><WeeklyRecap /></MobileSection>
    <MobileSection title="식사 통계"><EatingSummary /></MobileSection>
    <MobileSection title="열량 기록"><NutritionSummary /></MobileSection>
    <MobileSection title="방문 달력"><VisitCalendar /></MobileSection>
  </div>;

  return (
    <div className="page history-page">
      <header className="page-header">
        {/* 마지막 기록을 지우면 <ul>이 사라져 초점을 둘 곳이 없다 — 제목이 그 폴백이다.
            제목은 원래 초점을 받지 않는 요소라 tabIndex={-1}이 없으면 focus()가 조용히
            무시된다. -1이므로 Tab 순서에는 끼지 않는다. */}
        <h1 ref={headingRef} tabIndex={-1}>픽 히스토리</h1>
      </header>

      {!compact && overview}

      <ManualMealForm />

      <form className="menu-search" role="search" aria-label="픽 기록 검색"
        onSubmit={(event) => { event.preventDefault(); setKeyword(searchInput.trim()); }}>
        <label htmlFor={searchId}>픽 기록 검색</label>
        <input id={searchId} type="search" value={searchInput} maxLength={100}
          placeholder="메뉴 또는 식당 이름" onChange={(event) => setSearchInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.nativeEvent.isComposing || event.keyCode === 229)) {
              event.preventDefault();
            }
          }} />
        <button type="submit">기록 검색</button>
        {(keyword || searchInput) && <button type="button"
          onClick={() => { setSearchInput(""); setKeyword(""); }}>검색 초기화</button>}
        <p>아래 픽 기록 목록에서 찾습니다. 선택한 기간과 방문 상태를 함께 적용합니다.</p>
      </form>

      {/* 세 버튼은 "조회 기간"이라는 하나의 질문에 대한 선택지인데, 묶음에 이름이 없으면
          스크린리더에는 "7일 버튼, 30일 버튼, 전체 버튼"이 페이지에 그냥 흩어져 있는 것으로
          읽힌다. 무엇의 7일인지(기간인지 개수인지 정렬인지)가 어디에도 없고, aria-pressed로
          "7일 눌림"을 읽어줘 봐야 무엇이 눌린 것인지 모르는 것은 그대로다.
          role="group"은 화살표 키 이동 같은 동작을 약속하지 않으므로 지금 구현으로 지킬 수
          있다 — radiogroup으로 올리려면 roving tabindex까지 함께 와야 한다(#126). */}
      <div className="days-filter" role="group" aria-label="조회 기간">
        {DAYS_OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            className={days === option.value ? "active" : ""}
            // 선택된 기간을 색으로만 알리면 스크린리더에는 "7일, 버튼"으로만 읽혀
            // 지금 어느 기간을 보고 있는지 알 수 없다.
            aria-pressed={days === option.value}
            onClick={() => setDays(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>

      <div className="days-filter" role="group" aria-label="방문 상태">
        {([
          { label: "모두", value: undefined },
          { label: "방문", value: true },
          { label: "미방문", value: false },
        ] as const).map((option) => (
          <button
            key={option.label}
            type="button"
            className={visited === option.value ? "active" : ""}
            aria-pressed={visited === option.value}
            onClick={() => setVisited(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>

      <MobileSection title="기록 내려받기" className="history-export-section">
        <HistoryExport days={days} visited={visited} keyword={keyword} />
      </MobileSection>

      {historyQuery.isError && <>
        <p className="error" role="alert">{errorMessage(historyQuery.error)}</p>
        <button type="button" aria-disabled={historyQuery.isFetching || undefined}
          onClick={() => {
            if (!historyQuery.isFetching) {
              if (historyQuery.isFetchNextPageError) void historyQuery.fetchNextPage();
              else void historyQuery.refetch();
            }
          }}>픽 기록 다시 조회</button>
      </>}

      {/* 삭제 실패 시 목록만 새로고침되어 항목이 그대로 남는다 — 이유를 알려야 한다 */}
      {deleteMutation.isError && (
        <p className="error" role="alert">삭제하지 못했습니다. {errorMessage(deleteMutation.error)}</p>
      )}
      {undoVisitMutation.isError && (
        <p className="error" role="alert">방문 처리를 취소하지 못했습니다. {errorMessage(undoVisitMutation.error)}</p>
      )}
      {/* 기간 필터를 바꾸면 목록이 통째로 갈리는데 화면 아래가 조용히 다시 그려질 뿐이다.
          리전은 마운트 시점부터(비어 있더라도) DOM에 있어야 한다 — 내용과 함께 뒤늦게
          삽입되는 라이브 리전은 통지되지 않는다. */}
      <div role="status" aria-label="픽 기록 목록 상태">
        {historyQuery.isPending && <p>불러오는 중…</p>}
        {historyQuery.isSuccess && histories.length === 0 && (
          <p>
            {keyword ? "검색 조건에 맞는 픽 기록이 없습니다. 기간·방문 상태를 바꾸거나 검색을 초기화해 보세요." : visited === undefined ? (
              <>아직 픽 기록이 없어요. <Link to="/pick">오늘 뭐 먹을지 골라볼까요?</Link></>
            ) : "선택한 방문 상태의 픽 기록이 없어요."}
          </p>
        )}
        {historyQuery.isSuccess && histories.length > 0 && (
          <p className={keyword ? undefined : "sr-only"}>{listAnnouncement}</p>
        )}
      </div>

      {/* 결과가 0건일 때 빈 <ul>을 남기면 "목록, 항목 0개"로 읽혀 위 안내와 어긋난다.
          Safari + VoiceOver는 list-style: none이 걸린 <ul>의 목록 시맨틱을 지우므로
          role도 명시한다. */}
      {histories.length > 0 && (
      <ul ref={listRef} tabIndex={-1} className="card-list" role="list">
        {histories.map((history) => {
          // 화면에 보이는 이름, 버튼 이름, 확인 대화상자가 전부 같은 말을 쓰게 한 번만 만든다.
          const label = history.menuName ?? "삭제된 메뉴";
          const manual = history.source === "MANUAL";
          return (
          <li key={history.id} className="card history-card">
            <div className="card-main">
              <strong>{label}</strong>
              <time className="history-time" dateTime={history.recommendedAt}>
                {formatDateTime(history.recommendedAt)}
              </time>
              {manual ? (
                <span className="chip chip-tag">직접 기록</span>
              ) : history.isVisited ? (
                <span className="chip chip-tag">방문완료</span>
              ) : (
                <span className="chip">미방문</span>
              )}
              {history.mealSlot && <span className="chip">{MEAL_SLOT_LABELS[history.mealSlot]}</span>}
              {history.servings != null && history.servings !== 1 && <span className="chip">{history.servings}인분</span>}
              {/* 추정치라 "약"을 붙인다. 모르면 아무것도 띄우지 않는다 — 0kcal로 보이면 틀린 말이다. */}
              {history.kcal != null && <span className="chip">약 {history.kcal}kcal</span>}
              {/* 카드가 좁아 줄여 쓰고, 읽어 주는 이름은 풀어 둔다. */}
              {history.macros && (
                <span className="chip" aria-label={`탄수화물 ${history.macros.carbsG}g, 단백질 ${history.macros.proteinG}g, 지방 ${history.macros.fatG}g`}>
                  탄 {history.macros.carbsG} · 단 {history.macros.proteinG} · 지 {history.macros.fatG}g
                </span>
              )}
            </div>

            <p className="history-restaurant">
              {history.restaurantName ?? "기록된 식당 없음"}
            </p>

            <div className="card-actions">
              {history.isVisited ? (
                <>
                  {history.visitedAt && !manual && (
                    <span className="history-visited-at">
                      방문 시각{" "}
                      <time dateTime={history.visitedAt}>{formatDateTime(history.visitedAt)}</time>
                    </span>
                  )}
                </>
              ) : (
                <VisitAction
                  history={history}
                  menuId={history.menuId ?? null}
                  onVisited={() => {
                    if (visited === false) {
                      (histories.length <= 1 ? headingRef : listRef).current?.focus();
                    }
                    invalidate();
                  }}
                />
              )}
            </div>
            {compact && history.memo && <p className="history-memo-text">{history.memo}</p>}

            <MobileSection title="기록 상세"
              label={`${label} 기록 상세 (${formatDateTime(history.recommendedAt)})`}
              className="history-details">
              <div className="history-detail-content">
                {history.filterConditions.length > 0 && (
                  <div className="chip-row">
                    {history.filterConditions.map((condition, index) => (
                      <span key={index} className={filterChipClass(condition)}>
                        {filterLabel(condition)}
                      </span>
                    ))}
                  </div>
                )}

                <HistoryMemo historyId={history.id} label={`${label} (${formatDateTime(history.recommendedAt)})`}
                  memo={history.memo ?? null} showPreview={!compact} />
                {history.isVisited && <HistoryVisitTime historyId={history.id}
                  label={`${label} (${formatDateTime(history.recommendedAt)})`} />}

                <div className="card-actions">
                  {/* 직접 기록은 "먹었다"는 사실 자체라 방문 취소가 없다(서버도 거절한다). 잘못 적었으면 지운다. */}
                  {history.isVisited && !manual && (
                    <button
                      type="button"
                      disabled={undoVisitMutation.isPending}
                      aria-label={`${label} 방문 처리 취소 (${formatDateTime(history.recommendedAt)})`}
                      onClick={() => undoVisitMutation.mutate(history.id)}
                    >
                      {undoVisitMutation.isPending && undoVisitMutation.variables === history.id ? "처리 중…" : "방문 취소"}
                    </button>
                  )}
                  {/* 이름 없는 "삭제"가 기록 수만큼 늘어서고, 확인 대화상자마저 무엇을 지우는지
                      말하지 않아 되돌릴 수 없는 동작을 눈으로 확인할 방법이 없었다. 같은 메뉴를
                      여러 번 뽑을 수 있으므로 시각까지 넣어야 항목이 서로 구분된다. */}
                  <button
                    disabled={deleteMutation.isPending}
                    aria-label={`${label} 픽 기록 삭제 (${formatDateTime(history.recommendedAt)})`}
                    onClick={() => {
                      if (window.confirm(`'${label}' 픽 기록을 삭제할까요?`)) {
                        deleteMutation.mutate({ id: history.id, label });
                      }
                    }}
                  >
                    삭제
                  </button>
                </div>
              </div>
            </MobileSection>
          </li>
          );
        })}
      </ul>
      )}

      {historyQuery.hasNextPage && (
        <button
          disabled={historyQuery.isFetchingNextPage}
          onClick={() => historyQuery.fetchNextPage()}
        >
          {historyQuery.isFetchingNextPage ? "불러오는 중…" : "더 보기"}
        </button>
      )}
      {compact && overview}
    </div>
  );
}

function VisitAction({
  history,
  menuId,
  onVisited,
}: {
  history: HistorySummary;
  menuId: number | null;
  onVisited: () => void;
}) {
  const [candidates, setCandidates] = useState<MenuRestaurant[] | null>(null);
  const [selectedRestaurantId, setSelectedRestaurantId] = useState<number | undefined>(undefined);
  const [loadingCandidates, setLoadingCandidates] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const visitMutation = useMutation({
    mutationFn: (restaurantId?: number) => markVisited(history.id, restaurantId),
    onSuccess: onVisited,
  });

  const startVisit = async () => {
    if (menuId == null) {
      visitMutation.mutate(undefined);
      return;
    }
    setLoadError(null);
    setLoadingCandidates(true);
    try {
      const restaurants = await fetchMenuRestaurants(menuId);
      if (restaurants.length >= 2) {
        setCandidates(restaurants);
        setSelectedRestaurantId(restaurants[0].restaurantId);
      } else {
        visitMutation.mutate(restaurants[0]?.restaurantId);
      }
    } catch (error) {
      setLoadError(errorMessage(error));
    } finally {
      setLoadingCandidates(false);
    }
  };

  // 한 카드에 방문 확정·취소·삭제 버튼이 함께 있어, 이름이 없으면 각 컨트롤이 무엇을
  // 하는 것인지 알 수 없다. 히스토리 항목이 여러 개면 서로 구분되지도 않는다.
  // 콤보박스에만 있던 이 처리를 같은 카드의 버튼들에도 똑같이 적용한다.
  const label = history.menuName ?? "이 픽";

  if (candidates) {
    return (
      <span className="visit-choice">
        <select
          aria-label={`${label} 방문 식당 선택`}
          value={selectedRestaurantId}
          onChange={(e) => setSelectedRestaurantId(Number(e.target.value))}
        >
          {candidates.map((candidate) => (
            <option key={candidate.restaurantId} value={candidate.restaurantId}>
              {candidate.restaurantName}
            </option>
          ))}
        </select>
        <button
          disabled={visitMutation.isPending}
          aria-label={`${label} ${visitMutation.isPending ? "처리 중" : "선택한 식당으로 방문 확정"}`}
          onClick={() => visitMutation.mutate(selectedRestaurantId)}
        >
          {visitMutation.isPending ? "처리 중…" : "이 식당으로 방문 확정"}
        </button>
        <button
          type="button"
          aria-label={`${label} 방문 식당 선택 취소`}
          onClick={() => setCandidates(null)}
        >
          취소
        </button>
      </span>
    );
  }

  return (
    <span className="visit-action">
      <button
        disabled={loadingCandidates || visitMutation.isPending}
        aria-label={`${label} ${loadingCandidates || visitMutation.isPending ? "처리 중" : "방문했어요"}`}
        onClick={startVisit}
      >
        {loadingCandidates || visitMutation.isPending ? "처리 중…" : "방문했어요"}
      </button>
      {(loadError || visitMutation.isError) && (
        <span className="error" role="alert">{loadError ?? errorMessage(visitMutation.error)}</span>
      )}
    </span>
  );
}
