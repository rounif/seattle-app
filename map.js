const mapSupabaseClient = window.supabase.createClient(
    window.SUPABASE_CONFIG.url,
    window.SUPABASE_CONFIG.publishableKey
);

const mapMessage = document.querySelector(".map-message[role='status']");
const mapLoginPrompt = document.querySelector(".map-login-prompt");
const mapRegion = document.querySelector(".map-region");
const mapElement = document.querySelector(".all-places-map");
let placesMap = null;
let placeMarkers = null;
let cafeMarkers = null;
let activeUserId = null;
let requestNumber = 0;
let cafeRequestNumber = 0;

const cafeIcon = window.L.divIcon({
    className: "cafe-marker-icon",
    html: '<svg viewBox="0 0 28 40" aria-hidden="true"><path d="M14 1C6.8 1 1 6.8 1 14c0 9.2 13 25 13 25s13-15.8 13-25C27 6.8 21.2 1 14 1Z" fill="#d93025" stroke="#fff" stroke-width="2"/><circle cx="14" cy="14" r="5" fill="#fff"/></svg>',
    iconSize: [28, 40],
    iconAnchor: [14, 40],
    popupAnchor: [0, -38]
});

function showMapMessage(message) {
    mapMessage.textContent = message;
    mapMessage.hidden = !message;
}

function validCoordinates(place) {
    return Number.isFinite(place.latitude)
        && Number.isFinite(place.longitude)
        && place.latitude >= -90
        && place.latitude <= 90
        && place.longitude >= -180
        && place.longitude <= 180;
}

async function searchNearbyCafes(place, button, message) {
    const currentSearch = ++cafeRequestNumber;
    cafeMarkers.clearLayers();
    placesMap.setView([place.latitude, place.longitude], 16);
    button.disabled = true;
    message.textContent = "주변 카페를 찾는 중입니다.";

    const query = `[out:json][timeout:25];(node["amenity"="cafe"](around:500,${place.latitude},${place.longitude});way["amenity"="cafe"](around:500,${place.latitude},${place.longitude});relation["amenity"="cafe"](around:500,${place.latitude},${place.longitude}););out center 30;`;

    try {
        const response = await fetch("https://overpass-api.de/api/interpreter", {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
            body: new URLSearchParams({ data: query })
        });
        if (!response.ok) throw new Error(`Overpass API 요청 실패: ${response.status}`);

        const result = await response.json();
        if (!Array.isArray(result.elements)) throw new Error("Overpass API 응답 형식이 올바르지 않습니다.");
        if (currentSearch !== cafeRequestNumber) return;

        const cafes = result.elements
            .map((element) => ({
                name: element.tags?.name || "이름 없는 카페",
                latitude: element.lat ?? element.center?.lat,
                longitude: element.lon ?? element.center?.lon
            }))
            .filter(validCoordinates)
            .slice(0, 30);

        cafes.forEach((cafe) => {
            const cafeName = document.createElement("span");
            cafeName.textContent = cafe.name;
            window.L.marker([cafe.latitude, cafe.longitude], { icon: cafeIcon })
                .bindPopup(cafeName)
                .addTo(cafeMarkers);
        });

        message.textContent = `500m 안 카페 ${cafes.length}개를 찾았습니다.`;
    } catch (error) {
        console.error("주변 카페를 불러오지 못했습니다:", error);
        if (currentSearch === cafeRequestNumber) {
            message.textContent = "주변 카페를 불러오지 못했습니다.";
        }
    } finally {
        button.disabled = false;
    }
}

async function loadPlacesMap(userId) {
    const currentRequest = ++requestNumber;
    const { data, error } = await mapSupabaseClient
        .from("places")
        .select("id,name,latitude,longitude")
        .eq("user_id", userId)
        .order("id", { ascending: true });

    if (currentRequest !== requestNumber || activeUserId !== userId) return;

    if (error) {
        console.error("여행지 지도를 불러오지 못했습니다:", error);
        mapRegion.hidden = true;
        showMapMessage(`여행지 지도를 불러오지 못했습니다: ${error.message}`);
        return;
    }

    const placesWithCoordinates = data.filter(validCoordinates);
    if (placesWithCoordinates.length === 0) {
        mapRegion.hidden = true;
        showMapMessage("표시할 위치가 있는 여행지가 없습니다.");
        return;
    }

    showMapMessage("");
    mapRegion.hidden = false;

    if (!placesMap) {
        placesMap = window.L.map(mapElement);
        window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors'
        }).addTo(placesMap);
        placeMarkers = window.L.featureGroup().addTo(placesMap);
        cafeMarkers = window.L.featureGroup().addTo(placesMap);
    }

    placeMarkers.clearLayers();
    placesWithCoordinates.forEach((place) => {
        const nameLink = document.createElement("a");
        nameLink.href = `index.html#place-${encodeURIComponent(place.id)}`;
        nameLink.textContent = place.name;

        const popupContent = document.createElement("div");
        const cafeButton = document.createElement("button");
        const cafeMessage = document.createElement("p");
        cafeButton.className = "button button-primary cafe-search-button";
        cafeButton.type = "button";
        cafeButton.textContent = "주변 카페 보기";
        cafeMessage.className = "cafe-search-message";
        cafeMessage.setAttribute("role", "status");
        cafeButton.addEventListener("click", () => searchNearbyCafes(place, cafeButton, cafeMessage));
        popupContent.append(nameLink, cafeButton, cafeMessage);

        window.L.marker([place.latitude, place.longitude])
            .bindPopup(popupContent)
            .addTo(placeMarkers);
    });

    window.requestAnimationFrame(() => {
        if (currentRequest !== requestNumber || activeUserId !== userId) return;

        placesMap.invalidateSize();
        const bounds = placeMarkers.getBounds();
        if (placesWithCoordinates.length === 1) {
            placesMap.setView(bounds.getCenter(), 14);
        } else {
            placesMap.fitBounds(bounds, { padding: [32, 32], maxZoom: 14 });
        }
    });
}

mapSupabaseClient.auth.onAuthStateChange((_event, session) => {
    const user = session?.user ?? null;
    activeUserId = user?.id ?? null;
    requestNumber += 1;
    cafeRequestNumber += 1;
    if (cafeMarkers) cafeMarkers.clearLayers();

    if (!user) {
        if (placeMarkers) placeMarkers.clearLayers();
        mapRegion.hidden = true;
        mapLoginPrompt.hidden = false;
        showMapMessage("로그인이 필요합니다.");
        return;
    }

    mapLoginPrompt.hidden = true;
    showMapMessage("여행지 지도를 불러오는 중입니다.");
    window.setTimeout(() => loadPlacesMap(user.id), 0);
});
