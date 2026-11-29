import { expect, test, type Page, type Route } from "@playwright/test";

const now = "2026-09-08T12:00:00+09:00";

const menu = {
  id: 1,
  name: "김치찌개",
  memo: null,
  weight: 3,
  isExcluded: false,
  categories: [],
  tags: [],
  createdAt: now,
  updatedAt: now,
  version: 0,
};

const restaurant = {
  id: 1,
  name: "테스트식당",
  address: "서울 중구 세종대로 110",
  phone: "02-1234-5678",
  latitude: 37.5665,
  longitude: 126.978,
  naverUrl: "https://place.map.kakao.com/1",
  kakaoPlaceId: "place-1",
  createdAt: now,
  updatedAt: now,
  version: 0,
};

function api(route: Route, data: unknown, status = 200) {
  return route.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify({ success: true, data }),
  });
}

async function installFakeApi(page: Page) {
  let menuCreated = false;
  let restaurantCreated = false;
  let linked = false;
  let picked = false;
  let visited = false;
  let pickedCategories: string[] = [];

  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const method = request.method();

    if (path === "/api/v1/auth/signup" && method === "POST") return api(route, null);
    if (path === "/api/v1/auth/verify-email" && method === "POST") {
      return api(route, { accessToken: "e2e-access-token" });
    }
    if (path === "/api/v1/auth/refresh" && method === "POST") {
      return api(route, { accessToken: "e2e-access-token" });
    }
    if (path === "/api/v1/tags" && method === "GET") return api(route, []);
    if (path === "/api/v1/pick/preferences" && method === "GET") return api(route, []);
    if (path === "/api/v1/trends" && method === "GET") {
      const computedAt = new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 19);
      return api(route, {
        status: "READY",
        categories: [{ label: "한식", userCount: 12, rankOrder: 1 }],
        menus: [{ label: "김치찌개", userCount: 9, rankOrder: 1 }],
        windowDays: 7,
        minUsers: 5,
        maxLabels: 10,
        computedAt,
      });
    }
    // 빠른 픽은 픽 화면이 열릴 때 목록을 부른다. 이 여정은 프리셋을 쓰지 않으므로
    // 빈 목록을 준다 — 대역이 모르는 경로에서 던지도록 되어 있어(아래 throw) 여기
    // 없으면 픽 화면 자체가 뜨지 않는다.
    if (path === "/api/v1/pick/presets" && method === "GET") {
      return api(route, { presets: [], limit: 10 });
    }

    if (path === "/api/v1/menus" && method === "POST") {
      menuCreated = true;
      return api(route, menu, 201);
    }
    if (path === "/api/v1/menus" && method === "GET") {
      return api(route, {
        menus: menuCreated ? [menu] : [],
        nextCursor: null,
        hasNext: false,
      });
    }
    if (path === "/api/v1/menus/1/restaurants" && method === "POST") {
      linked = true;
      return api(route, {
        menuId: 1,
        restaurantId: 1,
        restaurantName: restaurant.name,
        rating: 3,
        memo: null,
      }, 201);
    }
    if (path === "/api/v1/menus/1/restaurants" && method === "GET") {
      return api(route, {
        menuRestaurants: linked
          ? [{ menuId: 1, restaurantId: 1, restaurantName: restaurant.name, rating: 3, memo: null }]
          : [],
      });
    }

    if (path === "/api/v1/kakao/search/keyword" && method === "GET") {
      return api(route, {
        meta: { total_count: 1, pageable_count: 1, is_end: true },
        documents: [{
          id: "place-1",
          place_name: restaurant.name,
          address_name: restaurant.address,
          road_address_name: restaurant.address,
          x: String(restaurant.longitude),
          y: String(restaurant.latitude),
          phone: restaurant.phone,
          place_url: restaurant.naverUrl,
          category_name: "음식점 > 한식",
          category_group_code: "FD6",
          category_group_name: "음식점",
          distance: "",
        }],
      });
    }
    if (path === "/api/v1/restaurants" && method === "POST") {
      restaurantCreated = true;
      return api(route, restaurant, 201);
    }
    if (path === "/api/v1/restaurants" && method === "GET") {
      return api(route, restaurantCreated ? [restaurant] : []);
    }
    if (path === "/api/v1/restaurants/1" && method === "GET") {
      return api(route, restaurant);
    }

    if (path === "/api/v1/pick" && method === "POST") {
      if (!menuCreated || !restaurantCreated || !linked) {
        return route.fulfill({ status: 409, contentType: "application/json", body: "{}" });
      }
      picked = true;
      pickedCategories = (request.postDataJSON() as { categories?: string[] }).categories ?? [];
      return api(route, {
        historyId: 1,
        menu,
        restaurants: [{
          id: restaurant.id,
          name: restaurant.name,
          address: restaurant.address,
          latitude: restaurant.latitude,
          longitude: restaurant.longitude,
          distance: null,
        }],
        reasons: ["선호도 3점을 반영했어요"],
      });
    }
    // 히스토리 화면의 식사 요약. 이 여정은 요약 내용을 보지 않으므로 빈 값으로 둔다.
    // 첫 사용자 안내. 이 여정은 안내를 지나 바로 뽑기로 가므로 needed=false로 둔다
    // (안내 자체는 OnboardingCard.test.tsx가 검증한다).
    if (path === "/api/v1/onboarding" && method === "GET") {
      return api(route, { needed: false, menus: [] });
    }
    if (path === "/api/v1/history/nutrition" && method === "GET") return api(route, { periodDays: 7, days: [], slots: [], totalKcal: 0, knownMeals: 0, unknownMeals: 0, averageKcal: null, truncated: false });
    if (path === "/api/v1/history/weekly" && method === "GET") return api(route, { weekStart: "2026-09-14", today: "2026-09-17", thisWeek: { eaten: 0, menuCount: 0, categories: [], topMenu: null }, lastWeek: { eaten: 0, menuCount: 0, categories: [], topMenu: null } });
    if (path === "/api/v1/history/summary" && method === "GET") {
      return api(route, {
        periodDays: 30, picks: picked ? 1 : 0, eaten: visited ? 1 : 0,
        categories: [], menus: [], forgottenMenus: [],
      });
    }
    if (path === "/api/v1/history" && method === "GET") {
      return api(route, {
        histories: picked ? [{
          id: 1,
          menuId: menu.id,
          menuName: menu.name,
          restaurantName: restaurant.name,
          isVisited: visited,
          recommendedAt: now,
          visitedAt: visited ? now : null,
          recommendationFeedback: null,
          filterConditions: [],
        }] : [],
        nextCursor: null,
        hasNext: false,
      });
    }
    if (path === "/api/v1/history/calendar" && method === "GET") {
      const month = url.searchParams.get("month")!;
      return api(route, {
        month,
        entries: visited ? [{ id: 1, menuName: menu.name, restaurantName: restaurant.name, visitedAt: `${month}-08T12:00:00` }] : [],
        truncated: false,
      });
    }
    if (path === "/api/v1/history/1/visit" && method === "PATCH") {
      visited = true;
      return api(route, null);
    }

    throw new Error(`처리하지 않은 E2E API 요청: ${method} ${path}`);
  });

  return { isVisited: () => visited, pickedCategories: () => pickedCategories };
}

test("가입부터 방문 처리까지 핵심 사용자 여정을 완료한다", async ({ page }) => {
  const state = await installFakeApi(page);

  await page.goto("/signup");
  await page.getByLabel("이메일").fill("e2e@example.com");
  await page.getByLabel("닉네임").fill("테스터");
  await page.getByLabel("비밀번호", { exact: true }).fill("password123!");
  await page.getByLabel("비밀번호 확인").fill("password123!");
  await page.getByRole("button", { name: "가입하기" }).click();
  await expect(page.getByRole("heading", { name: "메일을 확인해주세요" })).toBeVisible();

  await page.goto("/verify-email?token=e2e-token");
  await expect(page).toHaveURL(/\/menus$/);

  await page.getByRole("button", { name: "+ 새 메뉴" }).click();
  await page.getByLabel("메뉴 이름").fill(menu.name);
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.getByText(menu.name, { exact: true })).toBeVisible();

  await page.getByRole("link", { name: "식당", exact: true }).click();
  await page.getByRole("textbox", { name: "장소 검색어" }).fill(restaurant.name);
  await page.getByRole("button", { name: "검색", exact: true }).click();
  await page.getByRole("button", { name: `${restaurant.name} 저장` }).click();
  await expect(page.getByRole("button", { name: `${restaurant.name} 메뉴 연결` })).toBeVisible();

  await page.getByRole("button", { name: `${restaurant.name} 메뉴 연결` }).click();
  await page.getByRole("button", { name: menu.name, exact: true }).click();
  await page.getByRole("button", { name: "연결", exact: true }).click();
  await expect(page.getByRole("button", { name: `${restaurant.name} 메뉴 연결` })).toBeVisible();

  await page.getByRole("link", { name: "오늘 뭐 먹지" }).click();
  await page.getByRole("button", { name: /한식.*12명/ }).click();
  await expect(page.getByRole("button", { name: "한식", pressed: true })).toBeVisible();
  await page.getByRole("button", { name: "오늘의 메뉴 뽑기" }).click();
  await expect.poll(state.pickedCategories).toEqual(["한식"]);
  await expect(page.getByText(menu.name, { exact: true })).toBeVisible();

  await page.getByRole("link", { name: "히스토리", exact: true }).click();
  await page.getByRole("button", { name: `${menu.name} 방문했어요` }).click();
  await expect.poll(state.isVisited).toBe(true);
  await expect(page.getByText("방문완료", { exact: true })).toBeVisible();
  const calendar = page.getByRole("region", { name: "방문 기록 달력" });
  await expect(calendar.getByRole("heading", { name: "방문 기록 달력" })).toBeVisible();
  const currentMonthTable = calendar.getByRole("table", { name: /방문했어요 기록/ });
  await expect(currentMonthTable.getByText(menu.name, { exact: true })).toBeVisible();
  await expect(currentMonthTable.getByText(restaurant.name, { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "다음 달" })).toBeDisabled();
  await page.getByRole("button", { name: "이전 달" }).click();
  await expect(page.getByRole("button", { name: "다음 달" })).toBeEnabled();
  await expect(page.getByRole("table", { name: /방문했어요 기록/ })).toBeVisible();
});
