const GEOCODING_URL = "https://geocoding-api.open-meteo.com/v1/search";
const FORECAST_URL = "https://api.open-meteo.com/v1/forecast";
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
const weatherStatus = document.querySelector("#weather-status");
const weatherValues = document.querySelector("#weather-values");
const temperature = document.querySelector("#temperature");
const humidity = document.querySelector("#humidity");
const precipitation = document.querySelector("#precipitation");
const precipitationLabel = document.querySelector("#precipitation-label");
const candidates = document.querySelector("#candidates");
const candidateList = document.querySelector("#candidate-list");

let currentRequest = null;
let weatherRequest = null;

async function fetchJson(url, params, signal) {
  const response = await fetch(`${url}?${params}`, { signal });
  if (!response.ok) {
    throw new Error(`Open-Meteo API 오류: ${response.status}`);
  }
  return response.json();
}

async function fetchPlaces(name, signal) {
  const params = new URLSearchParams({
    name,
    count: MAX_RESULTS,
    language: "ko",
    format: "json",
  });
  const data = await fetchJson(GEOCODING_URL, params, signal);
  return data.results ?? []; // 결과가 없으면 results 필드 자체가 없다.
}

function fetchWeather(place, signal) {
  const params = new URLSearchParams({
    latitude: place.latitude,
    longitude: place.longitude,
    current: "temperature_2m,relative_humidity_2m,precipitation",
    timezone: "auto", // 시각을 해당 위치의 현지 시각으로 받는다.
  });
  return fetchJson(FORECAST_URL, params, signal);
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

function setWeatherStatus(message, isError = false) {
  weatherStatus.textContent = message;
  weatherStatus.classList.toggle("error", isError);
}

async function showWeather(place) {
  // 다른 위치를 고르면 이전 위치의 날씨 요청은 취소한다.
  weatherRequest?.abort();
  const request = new AbortController();
  weatherRequest = request;

  weatherValues.hidden = true;
  setWeatherStatus("날씨를 불러오는 중…");

  try {
    const { current, current_units: units } = await fetchWeather(place, request.signal);
    if (request.signal.aborted) return;

    temperature.textContent = `${current.temperature_2m}${units.temperature_2m}`;
    humidity.textContent = `${current.relative_humidity_2m}${units.relative_humidity_2m}`;
    precipitation.textContent = `${current.precipitation} ${units.precipitation}`;
    // 강수량은 순간값이 아니라 직전 interval초 동안의 합계다.
    precipitationLabel.textContent = `강수량 (최근 ${current.interval / 60}분)`;
    weatherValues.hidden = false;
    setWeatherStatus(`현지 시각 ${current.time.replace("T", " ")} 기준`);
  } catch (error) {
    if (request.signal.aborted) return;
    console.error(error);
    setWeatherStatus("날씨를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.", true);
  }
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
  showWeather(place);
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
