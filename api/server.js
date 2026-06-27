const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const cors = require('cors');
const bodyParser = require('body-parser');

require('dotenv').config();

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

const dbPath = path.join(__dirname, '..', 'db', 'database.sqlite');
const db = new sqlite3.Database(dbPath);

app.use(cors());
app.use(bodyParser.json());
app.use(express.static(path.join(__dirname, '..', 'public')));
app.use('/mobile', express.static(path.join(__dirname, '..', 'mobile')));

app.get('/mobile', (req, res) => res.sendFile(path.join(__dirname, '..', 'mobile', 'index.html')));
app.get('/mobile/', (req, res) => res.sendFile(path.join(__dirname, '..', 'mobile', 'index.html')));
app.get('/rfid-simulator', (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'rfid-simulator.html')));

// Helpers
const FARE_BASE = parseFloat(process.env.FARE_BASE) || 0.0;
const FARE_PER_KM = parseFloat(process.env.FARE_PER_KM) || 0.0;

const calculateDistance = (lat1, lon1, lat2, lon2) => {
    if (!lat1 || !lon1 || !lat2 || !lon2) return 0;
    const p = 0.017453292519943295; // Math.PI / 180
    const c = Math.cos;
    const a = 0.5 - c((lat2 - lat1) * p)/2 + 
            c(lat1 * p) * c(lat2 * p) * 
            (1 - c((lon2 - lon1) * p))/2;
    return 12742 * Math.asin(Math.sqrt(a)); // 2 * R; R = 6371 km
};

db.serialize(() => {
    const checkinsCols = [
        'checkout_time DATETIME', 'board_lat REAL', 'board_lng REAL',
        'exit_lat REAL', 'exit_lng REAL', 'distance_km REAL', 'fare REAL'
    ];
    checkinsCols.forEach(col => db.run(`ALTER TABLE passenger_checkins ADD COLUMN ${col}`, () => {}));
    
    db.run(`ALTER TABLE vehicles ADD COLUMN brand TEXT`, () => {});
    db.run(`ALTER TABLE vehicles ADD COLUMN capacity INTEGER`, () => {});
    
    db.run(`ALTER TABLE routes ADD COLUMN start_point TEXT`, () => {});
    db.run(`ALTER TABLE routes ADD COLUMN end_point TEXT`, () => {});
});

const query = (sql, params = []) => new Promise((resolve, reject) =>
    db.all(sql, params, (err, rows) => err ? reject(err) : resolve(rows)));

const queryOne = (sql, params = []) => new Promise((resolve, reject) =>
    db.get(sql, params, (err, row) => err ? reject(err) : resolve(row)));

const run = (sql, params = []) => new Promise((resolve, reject) =>
    db.run(sql, params, function (err) { err ? reject(err) : resolve(this); }));

const broadcast = (data) => {
    wss.clients.forEach(c => { if (c.readyState === WebSocket.OPEN) c.send(JSON.stringify(data)); });
};

const getStats = async () => {
    const [active, passengers, today, totalV, totalR] = await Promise.all([
        queryOne("SELECT COUNT(*) as count FROM trips WHERE end_time IS NULL"),
        queryOne("SELECT COUNT(*) as count FROM passenger_checkins pc JOIN trips t ON pc.trip_id=t.id WHERE t.end_time IS NULL AND pc.status='boarded'"),
        queryOne("SELECT COUNT(*) as count FROM passenger_checkins WHERE date(checkin_time)=date('now')"),
        queryOne("SELECT COUNT(*) as count FROM vehicles"),
        queryOne("SELECT COUNT(*) as count FROM routes"),
    ]);
    return {
        activeBuses: active?.count || 0,
        activePassengers: passengers?.count || 0,
        passengersToday: today?.count || 0,
        totalVehicles: totalV?.count || 0,
        totalRoutes: totalR?.count || 0,
    };
};

// WebSocket
wss.on('connection', async (ws) => {
    console.log('Client connected');
    try {
        const vehicles = await query(`
            SELECT v.*, t.latitude, t.longitude, t.speed,
                   (SELECT COUNT(*) FROM passenger_checkins pc JOIN trips t2 ON pc.trip_id=t2.id WHERE t2.vehicle_id=v.id AND t2.end_time IS NULL AND pc.status='boarded') as passenger_count,
                   tr.route_id, tr.id as trip_id, r.name as route_name
            FROM vehicles v
            LEFT JOIN (
                SELECT t1.* FROM vehicle_telemetry t1
                INNER JOIN (SELECT vehicle_id, MAX(timestamp) as max_ts FROM vehicle_telemetry GROUP BY vehicle_id) t2
                ON t1.vehicle_id=t2.vehicle_id AND t1.timestamp=t2.max_ts
            ) t ON v.id=t.vehicle_id
            LEFT JOIN trips tr ON v.id=tr.vehicle_id AND tr.end_time IS NULL
            LEFT JOIN routes r ON tr.route_id=r.id
        `);
        const routes = await query("SELECT * FROM routes");
        const stops = await query("SELECT * FROM stops");
        const routeStops = await query("SELECT * FROM route_stops ORDER BY sequence_order");
        const stats = await getStats();
        ws.send(JSON.stringify({ type: 'initial_data', vehicles, routes, stops, routeStops, stats }));
    } catch (err) { console.error('WS init error:', err); }
    ws.on('close', () => console.log('Client disconnected'));
});

// Vehicles
app.get('/api/vehicles', async (req, res) => {
    try {
        const rows = await query(`
            SELECT v.*, o.name as owner_name, tr.id as active_trip_id, r.name as route_name
            FROM vehicles v
            LEFT JOIN owners o ON v.owner_id=o.id
            LEFT JOIN trips tr ON v.id=tr.vehicle_id AND tr.end_time IS NULL
            LEFT JOIN routes r ON tr.route_id=r.id ORDER BY v.id
        `);
        res.json(rows);
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/vehicles', async (req, res) => {
    const { plate, model, brand, capacity, owner_id } = req.body;
    if (!plate) return res.status(400).json({ error: 'Plate is required' });
    try {
        const result = await run("INSERT INTO vehicles (plate,model,brand,capacity,owner_id,status) VALUES (?,?,?,?,?,'idle')", 
            [plate, model || 'Unknown', brand || 'Unknown', capacity || 20, owner_id || 1]);
        const vehicle = await queryOne("SELECT * FROM vehicles WHERE id=?", [result.lastID]);
        broadcast({ type: 'vehicle_added', vehicle });
        res.json(vehicle);
    } catch (err) {
        res.status(err.message.includes('UNIQUE') ? 409 : 500).json({ error: err.message.includes('UNIQUE') ? 'Plate already exists' : err.message });
    }
});

app.delete('/api/vehicles/:id', async (req, res) => {
    try {
        await run("UPDATE trips SET end_time=CURRENT_TIMESTAMP WHERE vehicle_id=? AND end_time IS NULL", [req.params.id]);
        await run("DELETE FROM vehicles WHERE id=?", [req.params.id]);
        broadcast({ type: 'vehicle_removed', vehicle_id: parseInt(req.params.id) });
        res.json({ success: true });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// Passengers
app.get('/api/passengers', async (req, res) => {
    try {
        const rows = await query(`
            SELECT p.*, v.plate as current_bus, r.name as current_route
            FROM passengers p
            LEFT JOIN (SELECT passenger_id, MAX(id) as max_id FROM passenger_checkins GROUP BY passenger_id) latest ON p.id=latest.passenger_id
            LEFT JOIN passenger_checkins pc ON pc.id=latest.max_id AND pc.status='boarded'
            LEFT JOIN trips t ON pc.trip_id=t.id AND t.end_time IS NULL
            LEFT JOIN vehicles v ON t.vehicle_id=v.id
            LEFT JOIN routes r ON t.route_id=r.id
            ORDER BY p.id
        `);
        res.json(rows);
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/passengers', async (req, res) => {
    const { name, card_uid, role } = req.body;
    if (!name || !card_uid) return res.status(400).json({ error: 'Name and Card UID are required' });
    try {
        const result = await run("INSERT INTO passengers (name,card_uid,role) VALUES (?,?,?)", [name, card_uid.toUpperCase(), role || 'student']);
        const passenger = await queryOne("SELECT * FROM passengers WHERE id=?", [result.lastID]);
        broadcast({ type: 'passenger_registered', passenger });
        res.json(passenger);
    } catch (err) {
        res.status(err.message.includes('UNIQUE') ? 409 : 500).json({ error: err.message.includes('UNIQUE') ? 'Card UID already registered' : err.message });
    }
});

app.delete('/api/passengers/:id', async (req, res) => {
    try {
        await run("DELETE FROM passengers WHERE id=?", [req.params.id]);
        res.json({ success: true });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/passengers/search', (req, res) => {
    const { card_uid } = req.query;
    db.get(`SELECT p.name, v.plate, v.id as vehicle_id FROM passengers p
        JOIN passenger_checkins pc ON p.id=pc.passenger_id
        JOIN trips t ON pc.trip_id=t.id
        JOIN vehicles v ON t.vehicle_id=v.id
        WHERE p.card_uid=? AND t.end_time IS NULL ORDER BY pc.checkin_time DESC LIMIT 1`, [card_uid], (err, row) => {
        if (err) return res.status(500).json({ error: err.message });
        if (!row) return res.status(404).json({ error: 'Passenger not found on any active trip' });
        res.json(row);
    });
});

// Trips
app.post('/api/trips', (req, res) => {
    const { vehicle_id, route_id } = req.body;
    db.run("UPDATE trips SET end_time=CURRENT_TIMESTAMP WHERE vehicle_id=? AND end_time IS NULL", [vehicle_id], (err) => {
        if (err) return res.status(500).json({ error: err.message });
        db.run("INSERT INTO trips (vehicle_id,route_id) VALUES (?,?)", [vehicle_id, route_id], function (err) {
            if (err) return res.status(500).json({ error: err.message });
            broadcast({ type: 'trip_started', vehicle_id: parseInt(vehicle_id), route_id: parseInt(route_id), trip_id: this.lastID });
            res.json({ id: this.lastID, vehicle_id, route_id });
        });
    });
});

app.post('/api/trips/end', async (req, res) => {
    const { vehicle_id } = req.body;
    try {
        await run("UPDATE trips SET end_time=CURRENT_TIMESTAMP WHERE vehicle_id=? AND end_time IS NULL", [vehicle_id]);
        broadcast({ type: 'trip_ended', vehicle_id: parseInt(vehicle_id) });
        res.json({ success: true });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/active-trips', (req, res) => {
    db.all(`SELECT t.id, v.plate, v.id as vehicle_id, r.name as route_name, r.id as route_id,
        SUM(CASE WHEN pc.status = 'boarded' THEN 1 ELSE 0 END) as passenger_count FROM trips t
        JOIN vehicles v ON t.vehicle_id=v.id JOIN routes r ON t.route_id=r.id
        LEFT JOIN passenger_checkins pc ON t.id=pc.trip_id
        WHERE t.end_time IS NULL GROUP BY t.id`, [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

app.get('/api/trips/history', async (req, res) => {
    try {
        const rows = await query(`SELECT t.id, v.plate, r.name as route_name, t.start_time, t.end_time,
            COUNT(pc.id) as total_passengers FROM trips t
            JOIN vehicles v ON t.vehicle_id=v.id LEFT JOIN routes r ON t.route_id=r.id
            LEFT JOIN passenger_checkins pc ON t.id=pc.trip_id GROUP BY t.id ORDER BY t.start_time DESC LIMIT 50`);
        res.json(rows);
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// Routes & Stops
app.get('/api/route-stops', (req, res) => {
    const { trip_id } = req.query;
    db.get("SELECT route_id FROM trips WHERE id=?", [trip_id], (err, trip) => {
        if (err || !trip) return res.status(404).json({ error: 'Trip not found' });
        db.all(`SELECT s.id, s.name, s.latitude, s.longitude, rs.sequence_order FROM stops s
            JOIN route_stops rs ON s.id=rs.stop_id WHERE rs.route_id=? ORDER BY rs.sequence_order`,
            [trip.route_id], (err, stops) => {
                if (err) return res.status(500).json({ error: err.message });
                res.json({ route_id: trip.route_id, stops });
            });
    });
});

app.get('/api/routes', (req, res) => {
    db.all(`SELECT r.*, COUNT(rs.stop_id) as stop_count FROM routes r
        LEFT JOIN route_stops rs ON r.id=rs.route_id GROUP BY r.id ORDER BY r.id`, [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

app.post('/api/routes', (req, res) => {
    const { name, description, start_point, end_point, stops } = req.body;
    db.run("INSERT INTO routes (name,description,start_point,end_point) VALUES (?,?,?,?)", 
        [name, description, start_point, end_point], function (err) {
        if (err) return res.status(500).json({ error: err.message });
        const routeId = this.lastID;
        const stmt = db.prepare("INSERT INTO route_stops (route_id,stop_id,sequence_order) VALUES (?,?,?)");
        stops.forEach((s, i) => stmt.run(routeId, s, i + 1));
        stmt.finalize();
        broadcast({ type: 'route_added', route: { id: routeId, name, description } });
        res.json({ id: routeId, name, description });
    });
});

app.put('/api/routes/:id', (req, res) => {
    const { name, description, start_point, end_point, stops } = req.body;
    const routeId = req.params.id;
    db.run("UPDATE routes SET name=?, description=?, start_point=?, end_point=? WHERE id=?", 
        [name, description, start_point, end_point, routeId], function (err) {
        if (err) return res.status(500).json({ error: err.message });
        
        db.run("DELETE FROM route_stops WHERE route_id=?", [routeId], (err) => {
            if (err) return res.status(500).json({ error: err.message });
            const stmt = db.prepare("INSERT INTO route_stops (route_id,stop_id,sequence_order) VALUES (?,?,?)");
            stops.forEach((s, i) => stmt.run(routeId, s, i + 1));
            stmt.finalize();
            broadcast({ type: 'route_updated', route: { id: routeId, name, description } });
            res.json({ id: routeId, name, description });
        });
    });
});

app.delete('/api/routes/:id', async (req, res) => {
    try {
        await run("DELETE FROM route_stops WHERE route_id=?", [req.params.id]);
        await run("DELETE FROM routes WHERE id=?", [req.params.id]);
        res.json({ success: true });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/stops', (req, res) => {
    db.all("SELECT * FROM stops", [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

app.post('/api/stops', (req, res) => {
    const { name, latitude, longitude } = req.body;
    db.run("INSERT INTO stops (name,latitude,longitude) VALUES (?,?,?)", [name, latitude, longitude], function (err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ id: this.lastID, name, latitude, longitude });
    });
});

// ETA
app.get('/api/eta', (req, res) => {
    const { stop_id } = req.query;
    // Find all routes that contain this stop
    db.all("SELECT route_id FROM route_stops WHERE stop_id=?", [stop_id], (err, routes) => {
        if (err || !routes?.length) return res.status(404).json({ error: 'Stop not assigned to any route' });
        
        const routeIds = routes.map(r => r.route_id);
        const placeholders = routeIds.map(() => '?').join(',');
        
        // Find active vehicles on any of these routes
        db.all(`SELECT v.id, v.plate, t.latitude, t.longitude, t.speed FROM vehicles v
            JOIN trips tr ON v.id=tr.vehicle_id AND tr.end_time IS NULL
            JOIN (SELECT t1.* FROM vehicle_telemetry t1 INNER JOIN
                (SELECT vehicle_id, MAX(timestamp) as max_ts FROM vehicle_telemetry GROUP BY vehicle_id) t2
                ON t1.vehicle_id=t2.vehicle_id AND t1.timestamp=t2.max_ts) t ON v.id=t.vehicle_id
            WHERE tr.route_id IN (${placeholders})`, routeIds, (err, vehicles) => {
            
            if (err || !vehicles?.length) return res.status(404).json({ error: 'No active vehicles on this route' });
            
            db.get("SELECT latitude, longitude FROM stops WHERE id=?", [stop_id], (err, stop) => {
                if (err || !stop) return res.status(404).json({ error: 'Stop not found' });
                
                const estimates = vehicles.map(tel => {
                    const dx = (tel.latitude - stop.latitude) * 111.32;
                    const dy = (tel.longitude - stop.longitude) * 111.32 * Math.cos(tel.latitude * Math.PI / 180);
                    const dist = Math.sqrt(dx * dx + dy * dy);
                    // Assume 20km/h if speed is 0
                    return { plate: tel.plate, distance: dist, etaMinutes: (dist / (tel.speed || 20)) * 60 };
                });
                
                const best = estimates.sort((a, b) => a.etaMinutes - b.etaMinutes)[0];
                res.json({ bus: best.plate, distance: best.distance.toFixed(2), etaMinutes: Math.round(best.etaMinutes) });
            });
        });
    });
});

// Check-in
app.post('/api/checkin', (req, res) => {
    const { card_uid, trip_id } = req.body;
    db.get("SELECT id, name FROM passengers WHERE card_uid=?", [card_uid], (err, passenger) => {
        if (err || !passenger) return res.status(404).json({ error: 'Passenger not found. Card not registered.' });
        
        // 1. Check if passenger is currently boarded ANYWHERE
        db.get(`SELECT pc.*, t.vehicle_id, v.plate 
                FROM passenger_checkins pc 
                JOIN trips t ON pc.trip_id=t.id 
                JOIN vehicles v ON t.vehicle_id=v.id
                WHERE pc.passenger_id=? AND pc.status='boarded' AND t.end_time IS NULL`, 
                [passenger.id], (err, activeCheckin) => {
            
            db.get("SELECT id, vehicle_id FROM trips WHERE id=?", [trip_id], (err, targetTrip) => {
                if (!targetTrip) return res.status(404).json({ error: 'Trip not found.' });

                db.get("SELECT latitude, longitude FROM vehicle_telemetry WHERE vehicle_id=? ORDER BY timestamp DESC LIMIT 1", [targetTrip.vehicle_id], (err, tel) => {
                    const lat = tel ? tel.latitude : null;
                    const lng = tel ? tel.longitude : null;

                    if (activeCheckin) {
                        // Passenger is already boarded somewhere
                        if (activeCheckin.trip_id === trip_id) {
                            // SAME TRIP -> Regular Unboard
                            const distance = calculateDistance(activeCheckin.board_lat, activeCheckin.board_lng, lat, lng);
                            const fare = FARE_BASE + (distance * FARE_PER_KM);
                            
                            db.run(`UPDATE passenger_checkins SET status='left', checkout_time=CURRENT_TIMESTAMP, exit_lat=?, exit_lng=?, distance_km=?, fare=? WHERE id=?`, 
                                [lat, lng, distance, fare, activeCheckin.id], function (err) {
                                if (err) return res.status(500).json({ error: err.message });
                                
                                db.get("SELECT COUNT(*) as count FROM passenger_checkins pc JOIN trips t ON pc.trip_id=t.id WHERE t.vehicle_id=? AND t.end_time IS NULL AND pc.status='boarded'", [targetTrip.vehicle_id], (err, row) => {
                                    broadcast({ type: 'passenger_update', vehicle_id: targetTrip.vehicle_id, passenger_count: row?.count || 0 });
                                    broadcast({ type: 'checkin_event', vehicle_id: targetTrip.vehicle_id, passenger_name: passenger.name, card_uid, action: 'left', fare });
                                });
                                res.json({ success: true, message: `Goodbye, ${passenger.name}! Unboarded from ${activeCheckin.plate}.`, status: 'left', fare });
                            });
                        } else {
                            // DIFFERENT TRIP -> Auto-Reset (Force Checkout old trip)
                            db.run(`UPDATE passenger_checkins SET status='left', checkout_time=CURRENT_TIMESTAMP, fare=0, distance_km=0 WHERE id=?`, [activeCheckin.id], (err) => {
                                // Now proceed to board the new trip
                                db.run("INSERT INTO passenger_checkins (trip_id,passenger_id,status,board_lat,board_lng) VALUES (?,?,'boarded',?,?)", 
                                    [trip_id, passenger.id, lat, lng], function (err) {
                                    if (err) return res.status(500).json({ error: err.message });
                                    
                                    db.get("SELECT COUNT(*) as count FROM passenger_checkins pc JOIN trips t ON pc.trip_id=t.id WHERE t.vehicle_id=? AND t.end_time IS NULL AND pc.status='boarded'", [targetTrip.vehicle_id], (err, row) => {
                                        broadcast({ type: 'passenger_update', vehicle_id: targetTrip.vehicle_id, passenger_count: row?.count || 0 });
                                        broadcast({ type: 'checkin_event', vehicle_id: targetTrip.vehicle_id, passenger_name: passenger.name, card_uid, action: 'boarded' });
                                    });
                                    res.json({ success: true, message: `Auto-reset successful. Welcome aboard the new bus, ${passenger.name}!`, status: 'boarded' });
                                });
                            });
                        }
                    } else {
                        // NOT BOARDED -> Board
                        db.run("INSERT INTO passenger_checkins (trip_id,passenger_id,status,board_lat,board_lng) VALUES (?,?,'boarded',?,?)", 
                            [trip_id, passenger.id, lat, lng], function (err) {
                            if (err) return res.status(500).json({ error: err.message });
                            
                            db.get("SELECT COUNT(*) as count FROM passenger_checkins pc JOIN trips t ON pc.trip_id=t.id WHERE t.vehicle_id=? AND t.end_time IS NULL AND pc.status='boarded'", [targetTrip.vehicle_id], (err, row) => {
                                broadcast({ type: 'passenger_update', vehicle_id: targetTrip.vehicle_id, passenger_count: row?.count || 0 });
                                broadcast({ type: 'checkin_event', vehicle_id: targetTrip.vehicle_id, passenger_name: passenger.name, card_uid, action: 'boarded' });
                            });
                            res.json({ success: true, message: `Welcome aboard, ${passenger.name}!`, status: 'boarded' });
                        });
                    }
                });
            });
        });
    });
});

// Ingest telemetry
app.post('/api/ingest', (req, res) => {
    const { vehicle_id, latitude, longitude, speed } = req.body;
    db.get("SELECT COUNT(*) as count FROM passenger_checkins pc JOIN trips t ON pc.trip_id=t.id WHERE t.vehicle_id=? AND t.end_time IS NULL AND pc.status='boarded'", [vehicle_id], (err, row) => {
        const passenger_count = row?.count || 0;
        db.run("INSERT INTO vehicle_telemetry (vehicle_id,latitude,longitude,speed,passenger_count) VALUES (?,?,?,?,?)",
            [vehicle_id, latitude, longitude, speed, passenger_count], function (err) {
                if (err) return res.status(500).json({ error: err.message });
                broadcast({ type: 'telemetry_update', vehicle_id, latitude, longitude, speed, passenger_count, timestamp: new Date().toISOString() });
                res.json({ success: true });
            });
    });
});

// Stats
app.get('/api/stats', async (req, res) => {
    try { res.json(await getStats()); } catch (err) { res.status(500).json({ error: err.message }); }
});

// Reporting
app.get('/api/reports', (req, res) => {
    const { vehicle_id, start_date, end_date } = req.query;
    let queryStr = `
        SELECT pc.*, p.name as passenger_name, v.plate, r.name as route_name, t.start_time as trip_start
        FROM passenger_checkins pc
        JOIN passengers p ON pc.passenger_id = p.id
        JOIN trips t ON pc.trip_id = t.id
        JOIN vehicles v ON t.vehicle_id = v.id
        JOIN routes r ON t.route_id = r.id
        WHERE 1=1
    `;
    const params = [];

    if (vehicle_id) {
        queryStr += " AND t.vehicle_id = ?";
        params.push(vehicle_id);
    }
    if (start_date) {
        queryStr += " AND pc.checkin_time >= ?";
        params.push(start_date);
    }
    if (end_date) {
        queryStr += " AND pc.checkin_time <= ?";
        params.push(end_date + " 23:59:59");
    }

    queryStr += " ORDER BY pc.checkin_time DESC";

    db.all(queryStr, params, (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

// Vehicle passengers
app.get('/api/vehicles/:id/passengers', (req, res) => {
    db.all(`SELECT p.name, p.card_uid, p.role, pc.checkin_time, pc.status FROM passengers p
        JOIN passenger_checkins pc ON p.id=pc.passenger_id
        JOIN trips t ON pc.trip_id=t.id
        WHERE t.vehicle_id=? AND t.end_time IS NULL AND pc.status='boarded' ORDER BY pc.checkin_time DESC`,
        [req.params.id], (err, rows) => {
            if (err) return res.status(500).json({ error: err.message });
            res.json(rows);
        });
});

// Passenger Journeys
app.get('/api/passengers/:id/journeys', (req, res) => {
    db.all(`SELECT t.id as trip_id, r.name as route_name, v.plate, pc.checkin_time, pc.checkout_time, pc.distance_km, pc.fare
        FROM passenger_checkins pc
        JOIN trips t ON pc.trip_id=t.id
        JOIN routes r ON t.route_id=r.id
        JOIN vehicles v ON t.vehicle_id=v.id
        WHERE pc.passenger_id=? ORDER BY pc.checkin_time DESC`,
        [req.params.id], (err, rows) => {
            if (err) return res.status(500).json({ error: err.message });
            res.json(rows);
        });
});

// Owners
app.get('/api/owners', async (req, res) => {
    try { res.json(await query("SELECT * FROM owners ORDER BY id")); } catch (err) { res.status(500).json({ error: err.message }); }
});

// Analytics & Regression
function linearRegression(x, y) {
    const n = x.length;
    if (n === 0) return { m: 0, c: 0 };
    let sumX = 0, sumY = 0, sumXY = 0, sumXX = 0;
    for (let i = 0; i < n; i++) {
        sumX += x[i];
        sumY += y[i];
        sumXY += x[i] * y[i];
        sumXX += x[i] * x[i];
    }
    const denominator = (n * sumXX - sumX * sumX);
    if (denominator === 0) return { m: 0, c: 0 };
    const m = (n * sumXY - sumX * sumY) / denominator;
    const c = (sumY - m * sumX) / n;
    return { m, c };
}

app.get('/api/analytics/regression', async (req, res) => {
    try {
        const rows = await query(`SELECT distance_km, 
                                  (julianday(checkout_time) - julianday(checkin_time)) * 24 * 60 AS travel_time_mins 
                                  FROM passenger_checkins 
                                  WHERE checkout_time IS NOT NULL AND distance_km > 0`);
        const x = rows.map(r => r.distance_km);
        const y = rows.map(r => r.travel_time_mins);
        const { m, c } = linearRegression(x, y);
        res.json({
            model: "Travel Time vs Distance",
            formula: "Time (mins) = m * Distance (km) + c",
            m: parseFloat(m.toFixed(4)),
            c: parseFloat(c.toFixed(4)),
            dataPoints: x.length
        });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/analytics/utilization', async (req, res) => {
    try {
        const data = await query(`
            SELECT date(checkin_time) as date, COUNT(*) as passengers, SUM(fare) as revenue 
            FROM passenger_checkins 
            GROUP BY date(checkin_time) ORDER BY date DESC LIMIT 30
        `);
        res.json(data);
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/analytics/volume-by-day', async (req, res) => {
    try {
        const data = await query(`
            SELECT strftime('%w', checkin_time) as day_of_week, COUNT(*) as passengers 
            FROM passenger_checkins 
            GROUP BY day_of_week ORDER BY day_of_week
        `);
        const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
        const formatted = data.map(d => ({ day: days[parseInt(d.day_of_week)], passengers: d.passengers }));
        res.json(formatted);
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/analytics/volume-by-session', async (req, res) => {
    try {
        const data = await query(`
            SELECT 
                CASE 
                    WHEN cast(strftime('%H', checkin_time) as integer) BETWEEN 5 AND 11 THEN 'Morning (5AM-11AM)'
                    WHEN cast(strftime('%H', checkin_time) as integer) BETWEEN 12 AND 16 THEN 'Afternoon (12PM-4PM)'
                    WHEN cast(strftime('%H', checkin_time) as integer) BETWEEN 17 AND 21 THEN 'Evening (5PM-9PM)'
                    ELSE 'Night (10PM-4AM)'
                END as session_name,
                COUNT(*) as passengers 
            FROM passenger_checkins 
            GROUP BY session_name
        `);
        res.json(data);
    } catch (err) { res.status(500).json({ error: err.message }); }
});

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => {
    console.log(`\n🚌 Vehicle Tracking Platform v2.0`);
    console.log(`─────────────────────────────────`);
    console.log(`✅ Server: http://localhost:${PORT}`);
    console.log(`📱 Mobile: http://localhost:${PORT}/mobile`);
    console.log(`📡 RFID:   http://localhost:${PORT}/rfid-simulator`);
    console.log(`─────────────────────────────────\n`);
});
