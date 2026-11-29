import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "../test/renderWithProviders";
import HistoryPage from "./HistoryPage";
import { fetchHistories, fetchMenuRestaurants, markVisited, unmarkVisited } from "../api/history";
import { fetchMenus } from "../api/menus";

vi.mock("../api/nutrition", () => ({
  fetchNutritionSummary: vi.fn().mockResolvedValue({
    periodDays: 7, days: [], slots: [], totalKcal: 0, knownMeals: 0, unknownMeals: 0, averageKcal: null, truncated: false,
  }),
}));
vi.mock("../api/history", () => ({
  fetchHistories: vi.fn(),
  fetchHistoryCsv: vi.fn(),
  fetchHistoryMemo: vi.fn(),
  updateHistoryMemo: vi.fn(),
  // 요약 절도 마운트되자마자 부른다. 빈 요약이면 이 파일이 보는 화면은 그대로다
  // (요약 자체는 EatingSummary.test.tsx가 검증한다).
  fetchEatingSummary: vi.fn().mockResolvedValue({
    periodDays: 30, picks: 0, eaten: 0, categories: [], menus: [], forgottenMenus: [],
  }),
  fetchWeeklyRecap: vi.fn().mockResolvedValue({
    weekStart: "2026-09-14", today: "2026-09-17",
    thisWeek: { eaten: 0, menuCount: 0, categories: [], topMenu: null },
    lastWeek: { eaten: 0, menuCount: 0, categories: [], topMenu: null },
  }),
  fetchHistoryCalendar: vi.fn().mockResolvedValue({ month: "2026-09", entries: [], truncated: false }),
  validateHistoryCalendar: vi.fn(),
  fetchMenuRestaurants: vi.fn(),
  markVisited: vi.fn(),
  unmarkVisited: vi.fn(),
  deleteHistory: vi.fn(),
  MEAL_SLOT_LABELS: { BREAKFAST: "아침", LUNCH: "점심", DINNER: "저녁", SNACK: "간식" },
}));
vi.mock("../api/menus", () => ({
  fetchMenus: vi.fn().mockRejectedValue(new Error("방문 기록은 메뉴 목록에 의존하지 않는다")),
}));

const fetchHistoriesMock = vi.mocked(fetchHistories);
const fetchMenuRestaurantsMock = vi.mocked(fetchMenuRestaurants);
const unmarkVisitedMock = vi.mocked(unmarkVisited);
const markVisitedMock = vi.mocked(markVisited);
const fetchMenusMock = vi.mocked(fetchMenus);

const KIMCHI_PICK = {
  id: 10,
  menuId: 1,
  menuName: "김치찌개",
  restaurantName: "진주회관",
  isVisited: false,
  recommendedAt: "2026-08-21T19:30:00",
  visitedAt: null,
  recommendationFeedback: null,
  filterConditions: [],
};

beforeEach(() => {
  fetchHistoriesMock.mockReset();
  fetchMenuRestaurantsMock.mockReset();
  unmarkVisitedMock.mockReset();
  markVisitedMock.mockReset();
  markVisitedMock.mockResolvedValue(undefined);
  fetchMenusMock.mockClear();
  unmarkVisitedMock.mockResolvedValue(undefined);
  fetchMenuRestaurantsMock.mockResolvedValue([]);
  fetchHistoriesMock.mockResolvedValue({
    histories: [KIMCHI_PICK],
    nextCursor: null,
    hasNext: false,
  });
});

describe("이력의 메뉴 ID로 식당 선택", () => {
  const RESTAURANTS = [
    { menuId: 7, restaurantId: 21, restaurantName: "첫 번째 집", rating: 3, memo: null },
    { menuId: 7, restaurantId: 22, restaurantName: "두 번째 집", rating: 4, memo: null },
  ].map((r) => ({ ...r, restaurantAddress: null, createdAt: "2026-10-05T12:00:00",
    updatedAt: "2026-10-05T12:00:00", version: 0 }));

  it("목록에 없는 오래된 메뉴도 이력 ID로 식당을 골라 방문 처리한다", async () => {
    fetchHistoriesMock.mockResolvedValue({
      histories: [{ ...KIMCHI_PICK, menuId: 7 }], nextCursor: null, hasNext: false,
    });
    fetchMenuRestaurantsMock.mockResolvedValue(RESTAURANTS);
    const user = userEvent.setup();
    renderWithProviders(<HistoryPage />);
    await screen.findByText("김치찌개");
    expect(fetchMenuRestaurantsMock).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "김치찌개 방문했어요" }));
    const choice = await screen.findByRole("combobox", { name: "김치찌개 방문 식당 선택" });
    await user.selectOptions(choice, "22");
    await user.click(screen.getByRole("button", { name: "김치찌개 선택한 식당으로 방문 확정" }));
    await waitFor(() => expect(markVisitedMock).toHaveBeenCalledWith(10, 22));
    expect(fetchMenuRestaurantsMock).toHaveBeenCalledWith(7);
    expect(fetchMenusMock).not.toHaveBeenCalled();
  });

  it("같은 이름의 두 메뉴도 각 이력의 ID로 다른 식당을 조회한다", async () => {
    fetchHistoriesMock.mockResolvedValue({ histories: [
      { ...KIMCHI_PICK, menuId: 7 }, { ...KIMCHI_PICK, id: 11, menuId: 8 },
    ], nextCursor: null, hasNext: false });
    fetchMenuRestaurantsMock.mockImplementation(async (id) => RESTAURANTS.map((r) => ({
      ...r, menuId: id, restaurantName: `${id}번 메뉴 식당 ${r.restaurantId}`,
    })));
    const user = userEvent.setup();
    renderWithProviders(<HistoryPage />);
    const rows = await screen.findAllByRole("listitem");
    await user.click(within(rows[0]).getByRole("button", { name: "김치찌개 방문했어요" }));
    expect(await within(rows[0]).findByRole("option", { name: "7번 메뉴 식당 21" })).toBeInTheDocument();
    await user.click(within(rows[1]).getByRole("button", { name: "김치찌개 방문했어요" }));
    expect(await within(rows[1]).findByRole("option", { name: "8번 메뉴 식당 21" })).toBeInTheDocument();
    expect(fetchMenuRestaurantsMock.mock.calls).toEqual([[7], [8]]);
  });

  it("다음 페이지의 기록에도 해당 메뉴 ID를 사용한다", async () => {
    fetchHistoriesMock.mockResolvedValueOnce({ histories: [KIMCHI_PICK], nextCursor: 10, hasNext: true });
    fetchHistoriesMock.mockResolvedValue({ histories: [
      { ...KIMCHI_PICK, id: 9, menuId: 700, menuName: "예전 메뉴" },
    ], nextCursor: null, hasNext: false });
    fetchMenuRestaurantsMock.mockResolvedValue(RESTAURANTS);
    const user = userEvent.setup();
    renderWithProviders(<HistoryPage />);
    await user.click(await screen.findByRole("button", { name: "더 보기" }));
    await user.click(await screen.findByRole("button", { name: "예전 메뉴 방문했어요" }));
    await screen.findByRole("combobox", { name: "예전 메뉴 방문 식당 선택" });
    expect(fetchMenuRestaurantsMock).toHaveBeenCalledWith(700);
    expect(fetchMenusMock).not.toHaveBeenCalled();
  });

  it.each([null, undefined])("메뉴 ID가 %s이면 식당을 추측하지 않고 기본 방문 처리한다", async (menuId) => {
    fetchHistoriesMock.mockResolvedValue({
      histories: [{ ...KIMCHI_PICK, menuId }], nextCursor: null, hasNext: false,
    });
    const user = userEvent.setup();
    renderWithProviders(<HistoryPage />);
    await user.click(await screen.findByRole("button", { name: "김치찌개 방문했어요" }));
    await waitFor(() => expect(markVisitedMock).toHaveBeenCalledWith(10, undefined));
    expect(fetchMenuRestaurantsMock).not.toHaveBeenCalled();
    expect(fetchMenusMock).not.toHaveBeenCalled();
  });

  it("식당 조회 실패 시 방문 처리하지 않고 재시도할 수 있다", async () => {
    fetchMenuRestaurantsMock.mockRejectedValueOnce(new Error("식당을 불러오지 못했습니다"))
      .mockResolvedValueOnce(RESTAURANTS);
    const user = userEvent.setup();
    renderWithProviders(<HistoryPage />);
    await user.click(await screen.findByRole("button", { name: "김치찌개 방문했어요" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("식당을 불러오지 못했습니다");
    expect(markVisitedMock).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "김치찌개 방문했어요" }));
    await screen.findByRole("combobox", { name: "김치찌개 방문 식당 선택" });
    expect(fetchMenuRestaurantsMock.mock.calls).toEqual([[1], [1]]);
  });
});

describe("픽 기록 이름 검색", () => {
  it("제출할 때 공백을 제거하고 기간과 방문 상태를 함께 보낸다", async () => {
    const user = userEvent.setup();
    renderWithProviders(<HistoryPage />);
    await screen.findByText("김치찌개");
    await user.click(screen.getByRole("button", { name: "30일" }));
    await user.click(within(screen.getByRole("group", { name: "방문 상태" })).getByRole("button", { name: "미방문" }));
    await waitFor(() => expect(fetchHistoriesMock).toHaveBeenLastCalledWith(undefined, 30, 20, false, undefined));
    const calls = fetchHistoriesMock.mock.calls.length;
    await user.type(screen.getByRole("searchbox", { name: "픽 기록 검색" }), "  진주  ");
    expect(fetchHistoriesMock).toHaveBeenCalledTimes(calls);
    await user.click(screen.getByRole("button", { name: "기록 검색" }));
    await waitFor(() => expect(fetchHistoriesMock).toHaveBeenLastCalledWith(undefined, 30, 20, false, "진주"));
    await user.click(screen.getByRole("button", { name: "검색 초기화" }));
    expect(screen.getByRole("searchbox")).toHaveValue("");
    expect(screen.getByRole("button", { name: "30일" })).toHaveAttribute("aria-pressed", "true");
    expect(within(screen.getByRole("group", { name: "방문 상태" })).getByRole("button", { name: "미방문" }))
      .toHaveAttribute("aria-pressed", "true");
  });

  it("검색 결과의 다음 페이지에도 같은 검색어를 보내며 다른 검색은 첫 페이지부터 조회한다", async () => {
    fetchHistoriesMock.mockImplementation(async (cursor, _days, _size, _visited, keyword) => {
      if (keyword === "회관") return { histories: [{ ...KIMCHI_PICK, id: 9, menuName: "비빔밥" }], nextCursor: null, hasNext: false };
      if (keyword === "김치") return cursor
        ? { histories: [{ ...KIMCHI_PICK, id: 7, menuName: "김치볶음밥" }], nextCursor: null, hasNext: false }
        : { histories: [KIMCHI_PICK], nextCursor: 10, hasNext: true };
      return { histories: [KIMCHI_PICK], nextCursor: null, hasNext: false };
    });
    const user = userEvent.setup();
    renderWithProviders(<HistoryPage />);
    await screen.findByText("김치찌개");
    await user.type(screen.getByRole("searchbox"), "김치");
    await user.click(screen.getByRole("button", { name: "기록 검색" }));
    await user.click(await screen.findByRole("button", { name: "더 보기" }));
    await screen.findByText("김치볶음밥");
    expect(fetchHistoriesMock).toHaveBeenLastCalledWith(10, 7, 20, undefined, "김치");
    await user.clear(screen.getByRole("searchbox"));
    await user.type(screen.getByRole("searchbox"), "회관");
    await user.click(screen.getByRole("button", { name: "기록 검색" }));
    await screen.findByText("비빔밥");
    expect(fetchHistoriesMock).toHaveBeenLastCalledWith(undefined, 7, 20, undefined, "회관");
    expect(screen.queryByText("김치볶음밥")).not.toBeInTheDocument();
  });

  it("결과 없음은 미등록 안내와 구분하고 실패한 검색을 같은 조건으로 재시도한다", async () => {
    let failed = false;
    fetchHistoriesMock.mockImplementation(async (_cursor, _days, _size, _visited, keyword) => {
      if (keyword && !failed) { failed = true; throw new Error("검색 연결 실패"); }
      return { histories: keyword ? [] : [KIMCHI_PICK], nextCursor: null, hasNext: false };
    });
    const user = userEvent.setup();
    renderWithProviders(<HistoryPage />);
    await screen.findByText("김치찌개");
    await user.type(screen.getByRole("searchbox"), "없는식당");
    await user.click(screen.getByRole("button", { name: "기록 검색" }));
    await screen.findByRole("button", { name: "픽 기록 다시 조회" });
    await user.click(screen.getByRole("button", { name: "픽 기록 다시 조회" }));
    await screen.findByText(/검색 조건에 맞는 픽 기록이 없습니다/);
    expect(screen.queryByText(/아직 픽 기록이 없어요/)).not.toBeInTheDocument();
    expect(fetchHistoriesMock).toHaveBeenLastCalledWith(undefined, 7, 20, undefined, "없는식당");
  });

  it("다음 페이지 실패 후 기존 결과를 유지하고 실패한 커서부터 재시도한다", async () => {
    let failed = false;
    fetchHistoriesMock.mockImplementation(async (cursor) => {
      if (cursor && !failed) { failed = true; throw new Error("다음 페이지 실패"); }
      return cursor
        ? { histories: [{ ...KIMCHI_PICK, id: 7, menuName: "김치볶음밥" }], nextCursor: null, hasNext: false }
        : { histories: [KIMCHI_PICK], nextCursor: 10, hasNext: true };
    });
    const user = userEvent.setup();
    renderWithProviders(<HistoryPage />);
    await screen.findByText("김치찌개");
    await user.type(screen.getByRole("searchbox"), "김치");
    await user.click(screen.getByRole("button", { name: "기록 검색" }));
    await user.click(await screen.findByRole("button", { name: "더 보기" }));
    await screen.findByRole("button", { name: "픽 기록 다시 조회" });
    expect(screen.getByText("김치찌개")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "픽 기록 다시 조회" }));
    await screen.findByText("김치볶음밥");
    expect(fetchHistoriesMock.mock.calls.slice(-2)).toEqual([
      [10, 7, 20, undefined, "김치"], [10, 7, 20, undefined, "김치"],
    ]);
  });

  it("늦게 도착한 이전 검색 응답이 현재 검색 결과를 바꾸지 않는다", async () => {
    let resolveOld!: (value: Awaited<ReturnType<typeof fetchHistories>>) => void;
    fetchHistoriesMock.mockImplementation(async (_cursor, _days, _size, _visited, keyword) => {
      if (keyword === "김치") return new Promise((resolve) => { resolveOld = resolve; });
      return { histories: [{ ...KIMCHI_PICK, menuName: keyword ? "현재 결과" : "김치찌개" }], nextCursor: null, hasNext: false };
    });
    const user = userEvent.setup();
    renderWithProviders(<HistoryPage />);
    await screen.findByText("김치찌개");
    await user.type(screen.getByRole("searchbox"), "김치");
    await user.click(screen.getByRole("button", { name: "기록 검색" }));
    await waitFor(() => expect(resolveOld).toBeDefined());
    await user.clear(screen.getByRole("searchbox"));
    await user.type(screen.getByRole("searchbox"), "회관");
    await user.click(screen.getByRole("button", { name: "기록 검색" }));
    await screen.findByText("현재 결과");
    resolveOld({ histories: [{ ...KIMCHI_PICK, menuName: "이전 결과" }], nextCursor: null, hasNext: false });
    await waitFor(() => expect(screen.getByText("현재 결과")).toBeVisible());
    expect(screen.queryByText("이전 결과")).not.toBeInTheDocument();
  });
});

describe("방문 처리 취소", () => {
  it("방문한 기록에서 취소하고 목록을 다시 읽는다", async () => {
    const user = userEvent.setup();
    fetchHistoriesMock.mockResolvedValueOnce({
      histories: [{ ...KIMCHI_PICK, isVisited: true, visitedAt: "2026-08-21T20:00:00" }],
      nextCursor: null,
      hasNext: false,
    });
    renderWithProviders(<HistoryPage />);

    await user.click(await screen.findByRole("button", { name: /김치찌개 방문 처리 취소/ }));

    await waitFor(() => expect(unmarkVisitedMock).toHaveBeenCalledWith(10));
    await waitFor(() => expect(fetchHistoriesMock).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole("button", { name: "김치찌개 방문했어요" })).toBeInTheDocument();
    expect(screen.getByRole("status", { name: "픽 기록 목록 상태" })).toHaveTextContent("방문 처리를 취소했습니다.");
  });
});

/**
 * 히스토리 카드 하나에 "방문했어요"와 "삭제"가 나란히 있고, 그 카드가 기록 수만큼 반복된다.
 *
 * <p>NVDA의 요소 목록이나 JAWS의 B 키 순회는 <b>버튼 이름만</b> 늘어놓는다. 이름에 항목이
 * 드러나지 않으면 "방문했어요, 삭제, 방문했어요, 삭제 …"만 남는다. 삭제는 되돌릴 수 없는데도
 * 확인 대화상자마저 무엇을 지우는지 말하지 않았다.
 *
 * <p>같은 메뉴를 여러 번 뽑을 수 있으므로 이름만으로는 항목이 구분되지 않는다 — 시각까지 넣는다.
 */
describe("히스토리 목록의 이름", () => {
  it("삭제 버튼이 어느 픽 기록의 것인지 시각까지 밝힌다", async () => {
    renderWithProviders(<HistoryPage />);

    expect(
      await screen.findByRole("button", { name: "김치찌개 픽 기록 삭제 (8월 21일 (금) 19:30)" }),
    ).toBeInTheDocument();
  });

  it("확인 대화상자도 무엇을 지우는지 말한다", async () => {
    const user = userEvent.setup();
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(false);
    renderWithProviders(<HistoryPage />);

    await user.click(await screen.findByRole("button", { name: /김치찌개 픽 기록 삭제/ }));

    expect(confirmSpy).toHaveBeenCalledWith("'김치찌개' 픽 기록을 삭제할까요?");
    confirmSpy.mockRestore();
  });

  it("방문 버튼이 어느 픽의 것인지 밝힌다", async () => {
    renderWithProviders(<HistoryPage />);

    expect(await screen.findByRole("button", { name: "김치찌개 방문했어요" })).toBeInTheDocument();
  });

  it("메뉴가 삭제된 기록도 이름 없는 버튼을 남기지 않는다", async () => {
    fetchHistoriesMock.mockResolvedValue({
      histories: [{ ...KIMCHI_PICK, menuId: null, menuName: null }],
      nextCursor: null,
      hasNext: false,
    });

    renderWithProviders(<HistoryPage />);

    expect(await screen.findByRole("button", { name: /삭제된 메뉴 픽 기록 삭제/ })).toBeInTheDocument();
    // VisitAction은 menuName이 null이면 "이 픽"으로 부른다 — 빈 이름을 만들지 않는다.
    expect(screen.getByRole("button", { name: "이 픽 방문했어요" })).toBeInTheDocument();
  });
});

/**
 * 기간 필터를 바꾸면 목록이 통째로 갈리는데, 화면 아래가 조용히 다시 그려질 뿐이었다.
 * 삭제도 마찬가지로 항목만 사라지고 아무 소리가 나지 않았다.
 */
describe("목록 상태 통지", () => {
  it("몇 개인지 알린다", async () => {
    renderWithProviders(<HistoryPage />);

    await waitFor(() => expect(screen.getByRole("status", { name: "픽 기록 목록 상태" })).toHaveTextContent("픽 기록 1개"));
  });

  it("삭제 성공을 이름과 함께 알린다", async () => {
    const user = userEvent.setup();
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    renderWithProviders(<HistoryPage />);

    await user.click(await screen.findByRole("button", { name: /김치찌개 픽 기록 삭제/ }));

    await waitFor(() =>
      expect(screen.getByRole("status", { name: "픽 기록 목록 상태" })).toHaveTextContent("'김치찌개' 픽 기록을 삭제했습니다."),
    );
    confirmSpy.mockRestore();
  });

  it("결과가 0건이면 빈 목록을 남기지 않는다", async () => {
    fetchHistoriesMock.mockResolvedValue({ histories: [], nextCursor: null, hasNext: false });

    renderWithProviders(<HistoryPage />);

    await waitFor(() => expect(screen.getByRole("status", { name: "픽 기록 목록 상태" })).toHaveTextContent(/아직 픽 기록이 없어요/));
    // 빈 <ul>이 남으면 "목록, 항목 0개"로 읽혀 위 안내와 어긋난다.
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });
});

/**
 * 날짜는 기계가 읽을 수 있는 형태로도 남겨야 하고, "전체"(3650일) 필터에서는 연도가 없으면
 * 작년 기록과 올해 기록이 똑같이 읽힌다.
 */
describe("날짜 표기", () => {
  it("<time datetime>으로 원본 시각을 남긴다", async () => {
    renderWithProviders(<HistoryPage />);

    const time = (await screen.findByText(/8월 21일/)).closest("time");
    expect(time).toHaveAttribute("datetime", "2026-08-21T19:30:00");
  });

  it("올해가 아닌 기록에는 연도를 붙인다", async () => {
    fetchHistoriesMock.mockResolvedValue({
      histories: [{ ...KIMCHI_PICK, recommendedAt: "2019-03-04T12:00:00" }],
      nextCursor: null,
      hasNext: false,
    });

    renderWithProviders(<HistoryPage />);

    expect(await screen.findByText(/2019년 3월 4일/)).toBeInTheDocument();
  });
});

/**
 * 삭제 버튼을 누른 그 <li>가 사라진다. window.confirm은 브라우저가 원래 버튼으로 초점을
 * 되돌려 주지만, 삭제가 성공하는 순간 그 버튼이 DOM에서 없어져 초점은 결국 {@code <body>}로
 * 떨어진다. 화면만 보면 아무 문제가 없어 보이고, 키보드 사용자만 다음 기록을 지우려고
 * 페이지 맨 위에서 Tab을 다시 눌러 내려와야 한다.
 */
describe("HistoryPage 삭제 후 초점", () => {
  const OTHER_PICK = { ...KIMCHI_PICK, id: 11, menuName: "된장찌개" };

  it("기록이 남아 있으면 초점이 목록으로 간다", async () => {
    const user = userEvent.setup();
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    fetchHistoriesMock.mockResolvedValueOnce({
      histories: [KIMCHI_PICK, OTHER_PICK],
      nextCursor: null,
      hasNext: false,
    });
    // 삭제 뒤 다시 불러오면 한 건만 남는다.
    fetchHistoriesMock.mockResolvedValue({
      histories: [OTHER_PICK],
      nextCursor: null,
      hasNext: false,
    });

    renderWithProviders(<HistoryPage />);

    await user.click(await screen.findByRole("button", { name: /김치찌개 픽 기록 삭제/ }));

    await waitFor(() => expect(screen.getByRole("list")).toHaveFocus());
    // 목록이 다시 그려져도 같은 <ul>이라 초점은 그대로 남아 있어야 한다.
    await waitFor(() => expect(screen.queryByText("김치찌개")).not.toBeInTheDocument());
    expect(screen.getByRole("list")).toHaveFocus();
    confirmSpy.mockRestore();
  });

  it("마지막 기록을 지우면 목록이 사라지므로 초점이 제목으로 간다", async () => {
    const user = userEvent.setup();
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    fetchHistoriesMock.mockResolvedValueOnce({
      histories: [KIMCHI_PICK],
      nextCursor: null,
      hasNext: false,
    });
    fetchHistoriesMock.mockResolvedValue({ histories: [], nextCursor: null, hasNext: false });

    renderWithProviders(<HistoryPage />);

    await user.click(await screen.findByRole("button", { name: /김치찌개 픽 기록 삭제/ }));

    // <ul>로 보냈다면 목록이 언마운트되는 순간 초점이 다시 <body>로 떨어진다.
    await waitFor(() => expect(screen.getByRole("heading", { name: "픽 히스토리" })).toHaveFocus());
    await waitFor(() => expect(screen.queryByRole("list")).not.toBeInTheDocument());
    expect(screen.getByRole("heading", { name: "픽 히스토리" })).toHaveFocus();
    confirmSpy.mockRestore();
  });
});

/**
 * 기간 버튼 3개는 aria-pressed로 눌린 상태를 올바르게 알리지만, 묶음에 이름이 없었다.
 *
 * <p>그러면 스크린리더에는 "7일 버튼, 30일 버튼, 전체 버튼"이 페이지에 그냥 흩어져 있는
 * 것으로 읽힌다. 무엇의 7일인지(기간인지 개수인지 정렬인지)가 어디에도 없어, "7일 눌림"을
 * 읽어줘 봐야 무엇이 눌린 것인지는 여전히 모른다.
 */
describe("기간 필터 그룹", () => {
  it("세 버튼이 '조회 기간'이라는 이름의 그룹으로 묶인다", async () => {
    renderWithProviders(<HistoryPage />);

    const group = await screen.findByRole("group", { name: "조회 기간" });

    // 이름만 맞고 버튼이 안 들어 있으면 그룹이 엉뚱한 곳에 붙은 것이다.
    expect(within(group).getByRole("button", { name: "7일" })).toBeInTheDocument();
    expect(within(group).getByRole("button", { name: "30일" })).toBeInTheDocument();
    expect(within(group).getByRole("button", { name: "전체" })).toBeInTheDocument();
  });
});

describe("방문 상태 필터", () => {
  it("방문과 미방문을 서버 조회 조건으로 보내고 빈 결과를 구분한다", async () => {
    const user = userEvent.setup();
    fetchHistoriesMock.mockResolvedValueOnce({
      histories: [KIMCHI_PICK], nextCursor: null, hasNext: false,
    });
    fetchHistoriesMock.mockResolvedValue({ histories: [], nextCursor: null, hasNext: false });
    renderWithProviders(<HistoryPage />);

    const group = await screen.findByRole("group", { name: "방문 상태" });
    await user.click(within(group).getByRole("button", { name: /^방문$/ }));
    await waitFor(() => expect(fetchHistoriesMock).toHaveBeenCalledWith(undefined, 7, 20, true, undefined));
    expect(await screen.findByText("선택한 방문 상태의 픽 기록이 없어요.")).toBeInTheDocument();

    await user.click(within(group).getByRole("button", { name: "미방문" }));
    await waitFor(() => expect(fetchHistoriesMock).toHaveBeenCalledWith(undefined, 7, 20, false, undefined));
    expect(within(group).getByRole("button", { name: "미방문" })).toHaveAttribute("aria-pressed", "true");
  });

  it("방문 필터에서 마지막 기록을 취소하면 제목으로 초점을 옮긴다", async () => {
    const user = userEvent.setup();
    const visitedPick = { ...KIMCHI_PICK, isVisited: true, visitedAt: "2026-08-21T20:00:00" };
    fetchHistoriesMock.mockResolvedValueOnce({ histories: [visitedPick], nextCursor: null, hasNext: false });
    fetchHistoriesMock.mockResolvedValueOnce({ histories: [visitedPick], nextCursor: null, hasNext: false });
    fetchHistoriesMock.mockResolvedValue({ histories: [], nextCursor: null, hasNext: false });
    renderWithProviders(<HistoryPage />);

    const group = await screen.findByRole("group", { name: "방문 상태" });
    await user.click(within(group).getByRole("button", { name: /^방문$/ }));
    await user.click(await screen.findByRole("button", { name: /김치찌개 방문 처리 취소/ }));

    await waitFor(() => expect(screen.getByRole("heading", { name: "픽 히스토리" })).toHaveFocus());
    await screen.findByText("선택한 방문 상태의 픽 기록이 없어요.");
  });
});

describe("직접 남긴 식사 기록", () => {
  it("직접 기록으로 표시하고 끼니를 보여 주며 방문 취소는 내놓지 않는다", async () => {
    fetchHistoriesMock.mockResolvedValue({
      histories: [{
        ...KIMCHI_PICK, id: 11, isVisited: true, restaurantName: null,
        recommendedAt: "2026-08-21T12:10:00", visitedAt: "2026-08-21T12:10:00",
        source: "MANUAL", mealSlot: "LUNCH", servings: 1.5, kcal: 735,
        macros: { carbsG: 120, proteinG: 31, fatG: 23 },
      }],
      nextCursor: null, hasNext: false,
    });
    const user = userEvent.setup();
    renderWithProviders(<HistoryPage />);
    const card = (await screen.findByText("직접 기록")).closest("li")!;
    expect(within(card).getByText("점심")).toBeVisible();
    expect(within(card).getByText("1.5인분")).toBeVisible();
    expect(within(card).getByText("약 735kcal")).toBeVisible();
    expect(within(card).getByLabelText("탄수화물 120g, 단백질 31g, 지방 23g"))
      .toHaveTextContent("탄 120 · 단 31 · 지 23g");
    expect(within(card).queryByText("방문완료")).not.toBeInTheDocument();
    expect(within(card).queryByText(/방문 시각/)).not.toBeInTheDocument();

    const details = within(card).queryByRole("button", { name: /기록 상세/ });
    if (details) await user.click(details);
    expect(within(card).queryByRole("button", { name: /방문 처리 취소/ })).not.toBeInTheDocument();
    expect(within(card).getByRole("button", { name: /픽 기록 삭제/ })).toBeInTheDocument();
  });
});
