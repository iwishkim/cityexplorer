let kakaoReady = false;
let map = null;
let marker = null;
let polyline = null;
let circle = null;
let ps = null;
let placeMarkers = [];

let userLat = null;
let userLng = null;
let currentWeather = "";
let currentTemp = null;
let currentHour = new Date().getHours();
let currentTimeText = "";
let situationText = "";
let recommendedActions = [];

let watchId = null;
let wakeLock = null;

let path = [];
let totalDistance = 0;
let movingTimeMs = 0;
let stayingTimeMs = 0;

let startedAt = null;
let lastPoint = null;
let lastTime = null;

let stayCenter = null;
let stayStartTime = null;
let activeStayIndex = null;

const MIN_MOVE_METER = 12;
const MAX_JUMP_METER = 80;
const MAX_ACCURACY = 80;
const STAY_RADIUS_METER = 18;
const STAY_MIN_MS = 2 * 60 * 1000;

let exploreRecord = {
  startedAt: null,
  endedAt: null,
  status: {},
  actions: [],
  points: [],
  places: [],
  stays: [],
  diary: "",
  totalDistance: 0,
  movingTimeMs: 0,
  stayingTimeMs: 0
};

window.onload = function () {
  if (typeof kakao === "undefined") {
    alert("카카오맵 SDK 로딩 실패. JavaScript 키와 도메인 등록을 확인하세요.");
    return;
  }

  kakao.maps.load(function () {
    kakaoReady = true;
    ps = new kakao.maps.services.Places();
    loadSavedRecord();
    updateLog("카카오맵 준비 완료");
  });
};

async function requestWakeLock() {
  try {
    if ("wakeLock" in navigator) {
      wakeLock = await navigator.wakeLock.request("screen");
      updateLog("화면 꺼짐 방지 활성화");
    }
  } catch (e) {
    updateLog("화면 꺼짐 방지 실패 또는 미지원");
  }
}

async function releaseWakeLock() {
  try {
    if (wakeLock) {
      await wakeLock.release();
      wakeLock = null;
    }
  } catch (e) {
    console.log(e);
  }
}

async function startSituation() {
  if (!kakaoReady) {
    alert("카카오맵 준비 중입니다.");
    return;
  }

  if (!navigator.geolocation) {
    alert("이 브라우저는 위치 기능을 지원하지 않습니다.");
    return;
  }

  await requestWakeLock();

  document.getElementById("statusCard").innerHTML = `
    📍 현재 위치 확인 중...<br>
    🕘 현재 시간 확인 중...<br>
    🌤 날씨 불러오는 중...<br>
    🧭 상황 판단 중...
  `;

  navigator.geolocation.getCurrentPosition(
    async function (position) {
      userLat = position.coords.latitude;
      userLng = position.coords.longitude;

      resetSessionData();
      await loadWeather(userLat, userLng);

      initMap(userLat, userLng);
      analyzeSituation();
      renderStatus();
      renderActions();
      searchBySituation();

      startTracking(position);
      saveRecord();
    },
    handleError,
    {
      enableHighAccuracy: true,
      maximumAge: 0,
      timeout: 15000
    }
  );
}

function resetSessionData() {
  if (watchId !== null) {
    navigator.geolocation.clearWatch(watchId);
    watchId = null;
  }

  startedAt = new Date();
  path = [];
  totalDistance = 0;
  movingTimeMs = 0;
  stayingTimeMs = 0;
  lastPoint = null;
  lastTime = null;
  stayCenter = null;
  stayStartTime = null;
  activeStayIndex = null;

  exploreRecord = {
    startedAt: startedAt.toISOString(),
    endedAt: null,
    status: {},
    actions: [],
    points: [],
    places: [],
    stays: [],
    diary: "",
    totalDistance: 0,
    movingTimeMs: 0,
    stayingTimeMs: 0
  };
}

async function loadWeather(lat, lng) {
  const now = new Date();
  currentHour = now.getHours();
  currentTimeText = now.toLocaleString("ko-KR", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  });

  try {
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current_weather=true`;

    const res = await fetch(url);
    const data = await res.json();

    currentTemp = data.current_weather.temperature;
    currentWeather = weatherCodeToText(data.current_weather.weathercode);
  } catch (e) {
    currentTemp = null;
    currentWeather = "날씨 불러오기 실패";
  }
}

function weatherCodeToText(code) {
  if ([0, 1].includes(code)) return "맑음";
  if ([2, 3].includes(code)) return "흐림";
  if ([45, 48].includes(code)) return "안개";
  if ([51, 53, 55, 61, 63, 65, 80, 81, 82].includes(code)) return "비";
  if ([71, 73, 75, 77, 85, 86].includes(code)) return "눈";
  if ([95, 96, 99].includes(code)) return "천둥";
  return "흐림";
}

function getTimeZoneLabel() {
  const h = currentHour;

  if (h >= 6 && h < 10) return "아침";
  if (h >= 10 && h < 14) return "점심시간";
  if (h >= 14 && h < 17) return "오후";
  if (h >= 17 && h < 20) return "저녁";
  if (h >= 20 || h < 1) return "밤";
  return "새벽";
}

function analyzeSituation() {
  const timeLabel = getTimeZoneLabel();
  const temp = currentTemp;
  const weather = currentWeather;

  let climate = "보통";

  if (temp !== null) {
    if (temp >= 30) climate = "더움";
    else if (temp <= 5) climate = "추움";
    else if (temp >= 25) climate = "따뜻함";
    else if (temp <= 12) climate = "쌀쌀함";
  }

  situationText = `${timeLabel} · ${weather} · ${climate}`;
  recommendedActions = [];

  if (weather === "비" || weather === "눈") {
    recommendedActions.push("☕ 실내 카페", "🎨 전시회", "🏬 실내공간");
  } else if (timeLabel === "점심시간") {
    recommendedActions.push("🍜 주변 맛집", "☕ 식후 카페", "🚶 짧은 산책");
  } else if (timeLabel === "오후") {
    recommendedActions.push("🎨 전시회", "☕ 카페", "🚶 산책코스");
  } else if (timeLabel === "저녁") {
    recommendedActions.push("🍽 저녁 맛집", "🌃 야경 산책", "🎭 공연");
  } else if (timeLabel === "밤") {
    recommendedActions.push("🌃 야경", "🚶 조용한 산책", "☕ 늦은 카페");
  } else if (timeLabel === "새벽") {
    recommendedActions.push("🥘 새벽시장", "🚶 조용한 거리", "☕ 24시간 카페");
  } else {
    recommendedActions.push("☕ 카페", "🚶 산책", "🍜 맛집");
  }

  if (temp !== null && temp >= 30) recommendedActions.unshift("❄️ 시원한 실내");
  if (temp !== null && temp <= 5) recommendedActions.unshift("🍲 따뜻한 음식");

  exploreRecord.status = {
    lat: userLat,
    lng: userLng,
    time: currentTimeText,
    hour: currentHour,
    weather: currentWeather,
    temperature: currentTemp,
    situation: situationText
  };

  exploreRecord.actions = recommendedActions;
}

function renderStatus() {
  document.getElementById("statusCard").innerHTML = `
    📍 현재 위치: ${userLat.toFixed(5)}, ${userLng.toFixed(5)}<br>
    🕘 현재 시간: ${currentTimeText}<br>
    🌤 현재 날씨: ${currentWeather} ${currentTemp !== null ? "/ " + currentTemp + "℃" : ""}<br>
    🧭 현재 상황: ${situationText}
  `;
}

function renderActions() {
  const box = document.getElementById("actionChips");
  box.innerHTML = "";

  recommendedActions.forEach(action => {
    const btn = document.createElement("button");
    btn.className = "chip";
    btn.textContent = action;
    btn.onclick = function () {
      const keyword = action.replace(/[^\uAC00-\uD7A3a-zA-Z0-9 ]/g, "").trim();
      searchKeyword(keyword);
    };
    box.appendChild(btn);
  });
}

function initMap(lat, lng) {
  const center = new kakao.maps.LatLng(lat, lng);
  const mapDiv = document.getElementById("map");
  mapDiv.innerHTML = "";

  map = new kakao.maps.Map(mapDiv, {
    center,
    level: 4
  });

  marker = new kakao.maps.Marker({
    map,
    position: center,
    title: "현재 위치"
  });

  polyline = new kakao.maps.Polyline({
    map,
    path: [],
    strokeWeight: 5,
    strokeColor: "#7c5cff",
    strokeOpacity: 0.9,
    strokeStyle: "solid"
  });

  if (circle) circle.setMap(null);

  circle = new kakao.maps.Circle({
    map,
    center,
    radius: 500,
    strokeWeight: 2,
    strokeColor: "#7c5cff",
    strokeOpacity: 0.8,
    fillColor: "#7c5cff",
    fillOpacity: 0.12
  });
}

function searchBySituation() {
  const timeLabel = getTimeZoneLabel();

  if (currentWeather === "비" || currentWeather === "눈") searchKeyword("전시");
  else if (timeLabel === "점심시간") searchCategory("FD6");
  else if (timeLabel === "오후") searchKeyword("전시");
  else if (timeLabel === "저녁") searchCategory("FD6");
  else if (timeLabel === "밤") searchKeyword("공원");
  else if (timeLabel === "새벽") searchKeyword("시장");
  else searchKeyword("카페");
}

function searchCategory(categoryCode) {
  if (!ps || !userLat || !userLng) return;

  clearPlaceMarkers();

  const loc = new kakao.maps.LatLng(userLat, userLng);

  ps.categorySearch(categoryCode, placeSearchCallback, {
    location: loc,
    radius: 500,
    sort: kakao.maps.services.SortBy.DISTANCE
  });
}

function searchKeyword(keyword) {
  if (!ps || !userLat || !userLng) return;

  clearPlaceMarkers();

  const loc = new kakao.maps.LatLng(userLat, userLng);

  ps.keywordSearch(keyword, placeSearchCallback, {
    location: loc,
    radius: 500,
    sort: kakao.maps.services.SortBy.DISTANCE
  });
}

function placeSearchCallback(data, status) {
  const list = document.getElementById("placeList");
  list.innerHTML = "";

  if (status !== kakao.maps.services.Status.OK || data.length === 0) {
    list.innerHTML = `
      <div class="place">
        <h3>주변 장소를 찾지 못했습니다</h3>
        <p>다른 행동 칩을 눌러 다시 검색해보세요.</p>
      </div>
    `;
    return;
  }

  exploreRecord.places = [];

  data.slice(0, 7).forEach(place => {
    addPlaceMarker(place);
    addPlaceCard(place);

    exploreRecord.places.push({
      name: place.place_name,
      category: place.category_name,
      address: place.road_address_name || place.address_name,
      distance: place.distance,
      url: place.place_url
    });
  });

  saveRecord();
}

function addPlaceMarker(place) {
  const pos = new kakao.maps.LatLng(place.y, place.x);

  const m = new kakao.maps.Marker({
    map,
    position: pos
  });

  placeMarkers.push(m);
}

function clearPlaceMarkers() {
  placeMarkers.forEach(m => m.setMap(null));
  placeMarkers = [];
}

function addPlaceCard(place) {
  const list = document.getElementById("placeList");
  const div = document.createElement("div");
  div.className = "place";

  div.innerHTML = `
    <h3>${place.place_name}</h3>
    <p>📍 ${place.road_address_name || place.address_name || "주소 없음"}</p>
    <p>👣 ${place.distance || "?"}m</p>
    <p>${makePlaceStory()}</p>
    <button class="secondary" style="width:100%;margin-top:8px;" onclick="openPlace('${place.place_url}')">
      카카오맵에서 보기
    </button>
  `;

  list.appendChild(div);
}

function makePlaceStory() {
  const timeLabel = getTimeZoneLabel();

  if (currentWeather === "비") return `비 오는 ${timeLabel}, 실내에서 머물며 오늘을 정리하기 좋은 장소입니다.`;
  if (timeLabel === "점심시간") return `점심시간에 현재 위치에서 가볍게 들러볼 만한 후보입니다.`;
  if (timeLabel === "오후") return `오후의 여유 시간에 들러보기 좋은 주변 탐험 장소입니다.`;
  if (timeLabel === "밤" || timeLabel === "저녁") return `오늘 ${timeLabel}, 도시의 분위기를 느끼며 지나가기 좋은 장소입니다.`;

  return `현재 위치에서 가까운 도시 탐험 후보입니다.`;
}

function openPlace(url) {
  window.open(url, "_blank");
}

function startTracking(firstPosition) {
  handleTrackingPosition(firstPosition);

  if (watchId !== null) navigator.geolocation.clearWatch(watchId);

  watchId = navigator.geolocation.watchPosition(
    handleTrackingPosition,
    handleError,
    {
      enableHighAccuracy: true,
      maximumAge: 1000,
      timeout: 10000
    }
  );
}

function handleTrackingPosition(position) {
  const lat = position.coords.latitude;
  const lng = position.coords.longitude;
  const accuracy = position.coords.accuracy;
  const now = new Date();

  if (accuracy > MAX_ACCURACY) {
    updateLog(`GPS 정확도 낮음 ${Math.round(accuracy)}m → 무시`);
    return;
  }

  const point = new kakao.maps.LatLng(lat, lng);

  if (!lastPoint) {
    acceptTrackPoint(point, lat, lng, accuracy, now, 0, "start");
    startStay(lat, lng, now);
    return;
  }

  const distance = getDistance(lastPoint.getLat(), lastPoint.getLng(), lat, lng);

  if (distance < MIN_MOVE_METER || distance < accuracy * 0.7) {
    checkStay(lat, lng, now);
    updateRecordBox();
    saveRecord();
    updateLog(`정지 또는 GPS 흔들림: ${Math.round(distance)}m`);
    return;
  }

  if (distance > MAX_JUMP_METER) {
    updateLog(`GPS 튐 감지 ${Math.round(distance)}m → 무시`);
    return;
  }

  movingTimeMs += now - lastTime;

  acceptTrackPoint(point, lat, lng, accuracy, now, distance, "move");
  checkStay(lat, lng, now);
}

function acceptTrackPoint(point, lat, lng, accuracy, now, distance, state) {
  totalDistance += distance;
  path.push(point);

  lastPoint = point;
  lastTime = now;

  userLat = lat;
  userLng = lng;

  if (marker) marker.setPosition(point);
  if (map) map.setCenter(point);
  if (polyline) polyline.setPath(path);

  exploreRecord.points.push({
    lat,
    lng,
    accuracy: Math.round(accuracy),
    state,
    timeISO: now.toISOString(),
    timeKST: now.toLocaleString("ko-KR", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit"
    }),
    distanceFromLast: Math.round(distance),
    totalDistance: Math.round(totalDistance)
  });

  exploreRecord.totalDistance = totalDistance;
  exploreRecord.movingTimeMs = movingTimeMs;
  exploreRecord.stayingTimeMs = stayingTimeMs;

  updateRecordBox();
  saveRecord();
}

function startStay(lat, lng, now) {
  stayCenter = { lat, lng };
  stayStartTime = now;
  activeStayIndex = null;
}

function checkStay(lat, lng, now) {
  if (!stayCenter) {
    startStay(lat, lng, now);
    return;
  }

  const d = getDistance(stayCenter.lat, stayCenter.lng, lat, lng);

  if (d <= STAY_RADIUS_METER) {
    const duration = now - stayStartTime;

    if (duration >= STAY_MIN_MS) {
      stayingTimeMs = duration;
      exploreRecord.stayingTimeMs = stayingTimeMs;

      if (activeStayIndex === null) {
        exploreRecord.stays.push({
          lat: stayCenter.lat,
          lng: stayCenter.lng,
          startedAtISO: stayStartTime.toISOString(),
          startedAtKST: stayStartTime.toLocaleString("ko-KR"),
          endedAtISO: now.toISOString(),
          endedAtKST: now.toLocaleString("ko-KR"),
          durationMs: duration
        });

        activeStayIndex = exploreRecord.stays.length - 1;
      } else {
        exploreRecord.stays[activeStayIndex].endedAtISO = now.toISOString();
        exploreRecord.stays[activeStayIndex].endedAtKST = now.toLocaleString("ko-KR");
        exploreRecord.stays[activeStayIndex].durationMs = duration;
      }
    }
  } else {
    startStay(lat, lng, now);
  }
}

function stopTracking() {
  if (watchId !== null) {
    navigator.geolocation.clearWatch(watchId);
    watchId = null;
  }

  releaseWakeLock();

  exploreRecord.endedAt = new Date().toISOString();
  saveRecord();
  generateDiary();
  updateLog("탐험 종료 및 저장 완료");
}

function updateRecordBox() {
  document.getElementById("recordBox").innerHTML = `
    이동거리 ${formatDistance(totalDistance)} · 
    이동시간 ${formatTime(movingTimeMs)} · 
    머문시간 ${formatTime(stayingTimeMs)}<br>
    저장 좌표 ${exploreRecord.points.length}개 · 
    머문 장소 ${exploreRecord.stays.length}개 ·
    추천 장소 ${exploreRecord.places.length}개
  `;
}

function generateDiary() {
  const s = exploreRecord.status || {};
  const places = exploreRecord.places || [];
  const placeNames = places.slice(0, 3).map(p => p.name).join(", ");

  let diary = "";

  diary += `오늘은 ${s.time || currentTimeText || "어느 시간"}에 도시 탐험을 시작했다.\n`;
  diary += `현재 위치는 위도 ${s.lat ? s.lat.toFixed(5) : "-"}, 경도 ${s.lng ? s.lng.toFixed(5) : "-"} 근처였다.\n`;

  if (s.weather) {
    diary += `날씨는 ${s.weather}`;
    if (s.temperature !== null && s.temperature !== undefined) {
      diary += `, 기온은 ${s.temperature}℃였다.\n`;
    } else {
      diary += `였다.\n`;
    }
  }

  if (s.situation) diary += `앱은 오늘의 상황을 '${s.situation}'로 판단했다.\n`;
  if (exploreRecord.actions?.length > 0) diary += `추천된 행동은 ${exploreRecord.actions.join(", ")}였다.\n`;
  if (placeNames) diary += `주변에서는 ${placeNames} 같은 장소가 눈에 들어왔다.\n`;

  diary += `이동거리는 ${formatDistance(exploreRecord.totalDistance || totalDistance)}, `;
  diary += `이동시간은 ${formatTime(exploreRecord.movingTimeMs || movingTimeMs)}, `;
  diary += `머문시간은 ${formatTime(exploreRecord.stayingTimeMs || stayingTimeMs)}로 기록되었다.\n`;

  if (exploreRecord.stays.length > 0) {
    diary += `중간에 한 장소에 머문 시간이 있어, 단순한 이동보다 도시 안에서 잠시 머문 경험이 남았다.\n`;
  }

  diary += `\n오늘의 도시는 단순한 지도 위의 점이 아니라, 시간과 날씨와 나의 움직임이 겹쳐진 하루의 기록이었다.`;

  document.getElementById("diaryText").value = diary;

  exploreRecord.diary = diary;
  saveRecord();
}

function saveRecord() {
  localStorage.setItem("cityDiaryRecord", JSON.stringify(exploreRecord));
  updateRecordBox();
}

function loadSavedRecord() {
  const data = localStorage.getItem("cityDiaryRecord");
  if (!data) return;

  try {
    exploreRecord = JSON.parse(data);

    if (exploreRecord.diary) {
      document.getElementById("diaryText").value = exploreRecord.diary;
    }

    totalDistance = exploreRecord.totalDistance || 0;
    movingTimeMs = exploreRecord.movingTimeMs || 0;
    stayingTimeMs = exploreRecord.stayingTimeMs || 0;

    updateRecordBox();
    updateLog("이전 기록 복원 완료");
  } catch (e) {
    console.log(e);
  }
}

function downloadRecord() {
  const data = localStorage.getItem("cityDiaryRecord");

  if (!data) {
    alert("저장된 기록이 없습니다.");
    return;
  }

  const blob = new Blob([data], { type: "application/json" });
  const url = URL.createObjectURL(blob);

  const a = document.createElement("a");
  a.href = url;
  a.download = "city-diary-record.json";
  a.click();

  URL.revokeObjectURL(url);
}

function resetAll() {
  if (watchId !== null) {
    navigator.geolocation.clearWatch(watchId);
    watchId = null;
  }

  releaseWakeLock();
  localStorage.removeItem("cityDiaryRecord");
  location.reload();
}

function handleError(error) {
  console.error(error);

  let message = "위치 정보를 가져오지 못했습니다.";

  if (error.code === 1) message = "위치 권한이 거부되었습니다.";
  else if (error.code === 2) message = "현재 위치를 찾을 수 없습니다.";
  else if (error.code === 3) message = "위치 확인 시간이 초과되었습니다.";

  alert(message);
  updateLog(message);
}

function updateLog(text) {
  const box = document.getElementById("logBox");
  if (box) box.innerText = text;
}

function formatDistance(meter) {
  if (!meter) return "0m";
  if (meter >= 1000) return (meter / 1000).toFixed(2) + "km";
  return Math.round(meter) + "m";
}

function formatTime(ms) {
  if (!ms) return "0분";

  const min = Math.floor(ms / 60000);
  const sec = Math.floor((ms % 60000) / 1000);

  if (min >= 60) {
    const h = Math.floor(min / 60);
    const m = min % 60;
    return `${h}시간 ${m}분`;
  }

  return `${min}분 ${sec}초`;
}

function getDistance(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) *
    Math.cos(toRad(lat2)) *
    Math.sin(dLng / 2) ** 2;

  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function toRad(value) {
  return value * Math.PI / 180;
}