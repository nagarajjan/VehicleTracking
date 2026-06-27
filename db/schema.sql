CREATE TABLE IF NOT EXISTS owners (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    contact TEXT
);

CREATE TABLE IF NOT EXISTS vehicles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER,
    plate TEXT NOT NULL UNIQUE,
    model TEXT,
    brand TEXT,
    capacity INTEGER,
    status TEXT DEFAULT 'idle',
    FOREIGN KEY (owner_id) REFERENCES owners(id)
);

CREATE TABLE IF NOT EXISTS trips (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    vehicle_id INTEGER,
    start_time DATETIME DEFAULT CURRENT_TIMESTAMP,
    end_time DATETIME,
    route TEXT,
    FOREIGN KEY (vehicle_id) REFERENCES vehicles(id)
);

CREATE TABLE IF NOT EXISTS passengers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    card_uid TEXT UNIQUE NOT NULL,
    role TEXT -- 'student', 'employee'
);

CREATE TABLE IF NOT EXISTS passenger_checkins (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    trip_id INTEGER,
    passenger_id INTEGER,
    checkin_time DATETIME DEFAULT CURRENT_TIMESTAMP,
    status TEXT DEFAULT 'boarded', -- 'waiting', 'boarded', 'left'
    checkout_time DATETIME,
    board_lat REAL,
    board_lng REAL,
    exit_lat REAL,
    exit_lng REAL,
    distance_km REAL,
    fare REAL,
    FOREIGN KEY (trip_id) REFERENCES trips(id),
    FOREIGN KEY (passenger_id) REFERENCES passengers(id)
);

CREATE TABLE IF NOT EXISTS vehicle_telemetry (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    vehicle_id INTEGER,
    latitude REAL,
    longitude REAL,
    speed REAL,
    passenger_count INTEGER,
    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (vehicle_id) REFERENCES vehicles(id)
);

CREATE TABLE IF NOT EXISTS routes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    description TEXT,
    start_point TEXT,
    end_point TEXT
);

CREATE TABLE IF NOT EXISTS stops (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    latitude REAL NOT NULL,
    longitude REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS route_stops (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    route_id INTEGER,
    stop_id INTEGER,
    sequence_order INTEGER,
    FOREIGN KEY (route_id) REFERENCES routes(id),
    FOREIGN KEY (stop_id) REFERENCES stops(id)
);

-- Update trips to include route_id
ALTER TABLE trips ADD COLUMN route_id INTEGER REFERENCES routes(id);

