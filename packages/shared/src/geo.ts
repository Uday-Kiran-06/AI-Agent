export const URBAN_TRAVEL_SPEED_KMH = 22;
export const HANDOVER_BUFFER_MIN = 4;

/**
 * Computes great-circle distance in kilometers using the Haversine formula.
 */
export function haversineDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371; // Earth radius in km
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((R * c).toFixed(2));
}

/**
 * Calculates delivery ETA in minutes:
 * ETA = prepTimeMin + ceil((distanceKm / 22 km/h) * 60) + 4 min handover buffer.
 * Returns null if neither coordinates nor distanceKm are available.
 */
export function calculateDeliveryEtaMinutes(params: {
  prepTimeMin: number;
  distanceKm?: number | null;
  userCoords?: { lat: number; lng: number } | null;
  restaurantCoords?: { lat: number; lng: number } | null;
}): { etaMinutes: number | null; distanceKm: number | null } {
  let dist = params.distanceKm ?? null;
  if (dist === null && params.userCoords && params.restaurantCoords) {
    dist = haversineDistanceKm(
      params.userCoords.lat,
      params.userCoords.lng,
      params.restaurantCoords.lat,
      params.restaurantCoords.lng
    );
  }
  if (dist === null || !Number.isFinite(dist)) {
    return { etaMinutes: null, distanceKm: null };
  }
  const travelMin = Math.ceil((dist / URBAN_TRAVEL_SPEED_KMH) * 60);
  return {
    etaMinutes: Math.max(5, Math.round(params.prepTimeMin) + travelMin + HANDOVER_BUFFER_MIN),
    distanceKm: dist,
  };
}
