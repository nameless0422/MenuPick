import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import { renderWithProviders } from "../test/renderWithProviders";
import WeeklyRecap from "./WeeklyRecap";
import { fetchWeeklyRecap, type WeekStats, type WeeklyRecap as Recap } from "../api/history";

vi.mock("../api/history", () => ({ fetchWeeklyRecap: vi.fn() }));

const fetchMock = vi.mocked(fetchWeeklyRecap);

const week = (overrides: Partial<WeekStats> = {}): WeekStats => ({
  eaten: 0, menuCount: 0, categories: [], topMenu: null, ...overrides,
});

const recap = (overrides: Partial<Recap> = {}): Recap => ({
  weekStart: "2026-11-23",
  today: "2026-11-26",
  thisWeek: week({
    eaten: 4, menuCount: 3,
    categories: [{ label: "한식", count: 3 }, { label: "일식", count: 1 }],
    topMenu: { label: "김치찌개", count: 2 },
  }),
  lastWeek: week({ eaten: 6, menuCount: 5, categories: [{ label: "한식", count: 6 }] }),
  ...overrides,
});

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockResolvedValue(recap());
});

describe("주간 돌아보기", () => {
  it("이번 주가 언제부터 며칠째인지 말한다", async () => {
    renderWithProviders(<WeeklyRecap />);

    expect(await screen.findByText(/11월 23일\(월\)부터 오늘까지/)).toHaveTextContent("4일째");
  });

  /** 진행 중인 주와 끝난 주를 견주므로, 어느 쪽이 전체인지 표 머리가 말해야 한다. */
  it("이번 주와 지난주를 표로 나란히 놓는다", async () => {
    renderWithProviders(<WeeklyRecap />);

    const table = await screen.findByRole("table", { name: "이번 주와 지난주 비교" });
    expect(within(table).getByRole("columnheader", { name: /이번 주.*오늘까지/ })).toBeInTheDocument();
    expect(within(table).getByRole("columnheader", { name: /지난주.*전체/ })).toBeInTheDocument();
    const eatenRow = within(table).getByRole("row", { name: /먹은 끼니/ });
    expect(eatenRow).toHaveTextContent("4번");
    expect(eatenRow).toHaveTextContent("6번");
    expect(within(table).getByRole("row", { name: /카테고리 종류/ })).toHaveTextContent("2가지1가지");
  });

  it("이번 주 카테고리와 가장 자주 먹은 메뉴를 보여준다", async () => {
    renderWithProviders(<WeeklyRecap />);

    expect(await screen.findByText(/가장 자주 먹은 메뉴/)).toHaveTextContent("김치찌개 (2번)");
    expect(screen.getByRole("heading", { name: "이번 주 먹은 카테고리" })).toBeInTheDocument();
    expect(screen.getByText("일식")).toBeInTheDocument();
  });

  it("가장 자주 먹은 메뉴가 없으면 그 줄을 그리지 않는다", async () => {
    fetchMock.mockResolvedValue(recap({ thisWeek: week({ eaten: 1, menuCount: 1 }) }));
    renderWithProviders(<WeeklyRecap />);

    await screen.findByRole("table");
    expect(screen.queryByText(/가장 자주 먹은 메뉴/)).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "이번 주 먹은 카테고리" })).not.toBeInTheDocument();
  });

  it("두 주 모두 비어 있으면 표 대신 한 줄로 말한다", async () => {
    fetchMock.mockResolvedValue(recap({ thisWeek: week(), lastWeek: week() }));
    renderWithProviders(<WeeklyRecap />);

    expect(await screen.findByText("이번 주와 지난주에 먹은 기록이 없어요.")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("불러오지 못하면 알린다", async () => {
    fetchMock.mockRejectedValue(new Error("boom"));
    renderWithProviders(<WeeklyRecap />);

    expect(await screen.findByRole("alert")).toBeInTheDocument();
  });
});
