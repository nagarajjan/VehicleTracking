// Telemetry simulator for all active vehicles

const API_URL = 'http://localhost:3001';

const vehicleStates = [
    { id: 1, lat: 51.505, lon: -0.09 },   // BUS-001 - North Campus area
    { id: 2, lat: 51.497, lon: -0.097 },   // BUS-002 - South Campus area
];

async function sendTelemetry(vehicle) {
    vehicle.lat += (Math.random() - 0.5) * 0.003;
    vehicle.lon += (Math.random() - 0.5) * 0.003;
    const speed = Math.floor(Math.random() * 50) + 10;

    const payload = {
        vehicle_id: vehicle.id,
        latitude: vehicle.lat,
        longitude: vehicle.lon,
        speed: speed
    };

    try {
        await fetch(`${API_URL}/api/ingest`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        console.log(`[BUS-${vehicle.id === 1 ? '001' : '002'}] Speed: ${speed} km/h | Lat: ${vehicle.lat.toFixed(4)} | Lon: ${vehicle.lon.toFixed(4)}`);
    } catch (err) {
        console.error(`Failed to send telemetry for vehicle ${vehicle.id}:`, err.message);
    }
}

setInterval(async () => {
    for (const v of vehicleStates) {
        await sendTelemetry(v);
    }
}, 3000);

console.log('Telemetry simulator started for all vehicles...');
