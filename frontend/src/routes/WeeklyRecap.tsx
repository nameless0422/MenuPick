import { useId } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchWeeklyRecap } from "../api/history";
import { apiErrorMessage } from "../api/http";

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

/**
 * 주간 돌아보기 — 이번 주(월~오늘)와 지난주(월~일)를 나란히 놓는다(D-096).
 *
 * 아래 "내 식사 기록"이 굴러가는 30일을 본다면 여기는 달력의 주를 본다. 판정은 하지 않는다 —
 * "다양했어요" 같은 말은 기준을 사용자 대신 정하는 것이라 숫자와 이름만 보여준다.
 *
 * 지난주는 일곱 날 전체이고 이번 주는 아직 진행 중이다. 그래서 표 머리에 "오늘까지"와 "전체"를
 * 적어 둔다 — 목요일에 이번 주가 적어 보이는 것은 덜 먹어서가 아니라 덜 지나서다.
 */
export default function WeeklyRecap() {
  const headingId = useId();
  const recapQuery = useQuery({ queryKey: ["history", "weekly"], queryFn: fetchWeeklyRecap });

  if (recapQuery.isPending) return null;

  if (recapQuery.isError) {
    return (
      <section className="card weekly-recap" aria-labelledby={headingId}>
        <h2 id={headingId}>이번 주 돌아보기</h2>
        <p className="error" role="alert">{apiErrorMessage(recapQuery.error)}</p>
      </section>
    );
  }

  const { weekStart, today, thisWeek, lastWeek } = recapQuery.data;
  const dayOfWeek = dayIndex(today, weekStart) + 1;

  return (
    <section className="card weekly-recap" aria-labelledby={headingId}>
      <h2 id={headingId}>이번 주 돌아보기</h2>
      <p className="settings-desc">
        {formatDay(weekStart)}부터 오늘까지{dayOfWeek > 0 ? ` · ${dayOfWeek}일째` : ""}
      </p>

      {thisWeek.eaten === 0 && lastWeek.eaten === 0 ? (
        // 빈 상태의 안내(무엇을 누르면 채워지는지)는 아래 "내 식사 기록"이 이미 한다 — 두 번 말하지 않는다.
        <p className="card-muted-hint">이번 주와 지난주에 먹은 기록이 없어요.</p>
      ) : (
        <>
          <table className="weekly-recap-table">
            <caption className="sr-only">이번 주와 지난주 비교</caption>
            <thead>
              <tr>
                <th scope="col"><span className="sr-only">항목</span></th>
                <th scope="col">이번 주 <span className="weekly-recap-note">오늘까지</span></th>
                <th scope="col">지난주 <span className="weekly-recap-note">전체</span></th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">먹은 끼니</th>
                <td>{thisWeek.eaten}번</td>
                <td>{lastWeek.eaten}번</td>
              </tr>
              <tr>
                <th scope="row">메뉴 종류</th>
                <td>{thisWeek.menuCount}가지</td>
                <td>{lastWeek.menuCount}가지</td>
              </tr>
              <tr>
                <th scope="row">카테고리 종류</th>
                <td>{thisWeek.categories.length}가지</td>
                <td>{lastWeek.categories.length}가지</td>
              </tr>
            </tbody>
          </table>

          {thisWeek.categories.length > 0 && (
            <div>
              <h3>이번 주 먹은 카테고리</h3>
              <ul className="chip-row" role="list">
                {thisWeek.categories.map((entry) => (
                  <li key={entry.label} className="chip chip-tag">
                    {entry.label} <span className="eating-summary-count">{entry.count}번</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {thisWeek.topMenu && (
            <p className="weekly-recap-top">
              이번 주 가장 자주 먹은 메뉴는 <strong>{thisWeek.topMenu.label}</strong>
              {" "}({thisWeek.topMenu.count}번)이에요.
            </p>
          )}
        </>
      )}
    </section>
  );
}

/** "2026-11-23" → "11월 23일(월)". 문자열을 직접 나눈다 — new Date()는 브라우저 시간대로 읽어 하루가 어긋날 수 있다. */
function formatDay(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  if (!y || !m || !d) return isoDate;
  const weekday = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${m}월 ${d}일(${weekday})`;
}

/** 두 날짜 사이의 날 수. 읽을 수 없으면 -1. */
function dayIndex(isoDate: string, fromIsoDate: string): number {
  const toUtc = (s: string) => {
    const [y, m, d] = s.split("-").map(Number);
    return y && m && d ? Date.UTC(y, m - 1, d) : NaN;
  };
  const diff = (toUtc(isoDate) - toUtc(fromIsoDate)) / 86_400_000;
  return Number.isFinite(diff) && diff >= 0 && diff < 7 ? diff : -1;
}
