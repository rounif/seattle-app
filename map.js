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
let activeUserId = null;
let requestNumber = 0;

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
    }

    placeMarkers.clearLayers();
    placesWithCoordinates.forEach((place) => {
        const nameLink = document.createElement("a");
        nameLink.href = `index.html#place-${encodeURIComponent(place.id)}`;
        nameLink.textContent = place.name;

        window.L.marker([place.latitude, place.longitude])
            .bindPopup(nameLink)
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
