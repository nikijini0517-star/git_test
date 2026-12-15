const API_URL = "https://geocoding-api.open-meteo.com/v1/search";
const MAX_RESULTS = 10;

// API에는 한국 도시가 "서울특별시", "수원시"처럼 정식 명칭으로 등록되어 있어
// "서울"만 검색하면 결과가 없거나 이름이 같은 작은 마을만 나온다.
// 그래서 한글 검색어는 아래 접미사를 붙인 이름도 함께 찾는다.
const KOREAN_SUFFIXES = ["특별시", "광역시", "시", "도"];

const form = document.querySelector("#search-form");
const input = document.querySelector("#location-input");
const statusText = document.querySelector("#status");
const result = document.querySelector("#result");
const placeName = document.querySelector("#place-name");
const placeRegion = document.querySelector("#place-region");
const latitude = document.querySelector("#latitude");
const longitude = document.querySelector("#longitude");
const copyButton = document.querySelector("#copy-button");
const mapLink = document.querySelector("#map-link");
const candidates = document.querySelector("#candidates");
const candidateList = document.querySelector("#candidate-list");

let currentRequest = null;

async function fetchPlaces(name, signal) {
  const params = new URLSearchParams({
    name,
    count: MAX_RESULTS,
    language: "ko",
    format: "json",
  });
  const response = await fetch(`${API_URL}?${params}`, { signal });
  if (!response.ok) {
    throw new Error(`Open-Meteo API 오류: ${response.status}`);
  }
  const data = await response.json();
  return data.results ?? []; // 결과가 없으면 results 필드 자체가 없다.
}

async function searchPlaces(query, signal) {
  const isKoreanName = /^[가-힣]{2,}$/.test(query);
  const officialNames = isKoreanName
    ? KOREAN_SUFFIXES.map((suffix) => query + suffix)
    : [];

  const [places, ...officialPlaces] = await Promise.all([
    fetchPlaces(query, signal),
    ...officialNames.map(async (name) => {
      const found = await fetchPlaces(name, signal);
      return found.filter((place) => place.name === name);
    }),
  ]);

  // 중복을 없애고 인구가 많은 곳부터 보여 준다.
  const unique = new Map(
    [...places, ...officialPlaces.flat()].map((place) => [place.id, place])
  );
  return [...unique.values()]
    .sort((a, b) => (b.population ?? 0) - (a.population ?? 0))
    .slice(0, MAX_RESULTS);
}

function getRegion(place) {
  const parts = [place.country, place.admin1, place.admin2];
  return [...new Set(parts)]
    .filter((part) => part && part !== place.name)
    .join(" ");
}

function setStatus(message, isError = false) {
  statusText.textContent = message;
  statusText.classList.toggle("error", isError);
}

function showPlace(place) {
  placeName.textContent = place.name;
  placeRegion.textContent = getRegion(place);
  latitude.textContent = place.latitude;
  longitude.textContent = place.longitude;
  mapLink.href =
    `https://www.openstreetmap.org/?mlat=${place.latitude}&mlon=${place.longitude}` +
    `#map=12/${place.latitude}/${place.longitude}`;
  result.hidden = false;
}

function showCandidates(places) {
  const items = places.map((place, index) => {
    const label = document.createElement("span");
    label.textContent = [place.name, getRegion(place)].filter(Boolean).join(", ");

    const coords = document.createElement("span");
    coords.className = "coords";
    coords.textContent = `${place.latitude}, ${place.longitude}`;

    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("aria-pressed", String(index === 0));
    button.append(label, coords);
    button.addEventListener("click", () => {
      for (const other of candidateList.querySelectorAll("button")) {
        other.setAttribute("aria-pressed", String(other === button));
      }
      setStatus("");
      showPlace(place);
      result.scrollIntoView({ block: "nearest" });
    });

    const item = document.createElement("li");
    item.append(button);
    return item;
  });

  candidateList.replaceChildren(...items);
  candidates.hidden = places.length < 2;
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();

  // 이전 검색이 늦게 끝나 새 결과를 덮어쓰지 않도록 취소한다.
  currentRequest?.abort();
  const request = new AbortController();
  currentRequest = request;

  result.hidden = true;
  candidates.hidden = true;

  const query = input.value.trim();
  if (query.length < 2) {
    setStatus("위치 이름을 두 글자 이상 입력해 주세요.", true);
    return;
  }

  setStatus("검색 중…");
  try {
    const places = await searchPlaces(query, request.signal);
    if (request.signal.aborted) return;

    if (places.length === 0) {
      setStatus(
        `'${query}'을(를) 찾지 못했습니다. 정식 명칭(예: 제주시)이나 영문 이름으로 검색해 보세요.`,
        true
      );
      return;
    }
    setStatus("");
    showPlace(places[0]);
    showCandidates(places);
  } catch (error) {
    if (request.signal.aborted) return;
    console.error(error);
    setStatus("위치를 불러오지 못했습니다. 인터넷 연결을 확인하고 다시 시도해 주세요.", true);
  }
});

copyButton.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(`${latitude.textContent}, ${longitude.textContent}`);
    setStatus("좌표를 복사했습니다.");
  } catch {
    setStatus("복사하지 못했습니다. 좌표를 직접 선택해 복사해 주세요.", true);
  }
});
