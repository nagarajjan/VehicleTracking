const sqlite3 = require('sqlite3').verbose();
const fs = require('fs');
const path = require('path');

const dbPath = path.join(__dirname, 'database.sqlite');
const schemaPath = path.join(__dirname, 'schema.sql');

const db = new sqlite3.Database(dbPath, (err) => {
    if (err) {
        console.error('Error opening database', err);
    } else {
        console.log('Connected to SQLite database');
        const schema = fs.readFileSync(schemaPath, 'utf8');
        db.exec(schema, (err) => {
            if (err) {
                console.error('Error initializing schema', err);
            } else {
                console.log('Database schema initialized');
                
                // Seed some data if empty
                db.get("SELECT COUNT(*) as count FROM owners", (err, row) => {
                    if (err || !row || row.count === 0) {
                        db.serialize(() => {
                            db.run("INSERT INTO owners (id, name, contact) VALUES (1, 'University Admin', 'admin@univ.edu')");
                            db.run("INSERT INTO vehicles (id, owner_id, plate, model) VALUES (1, 1, 'BUS-001', 'Mercedes Sprinter')");
                            db.run("INSERT INTO vehicles (id, owner_id, plate, model) VALUES (2, 1, 'BUS-002', 'Toyota Coaster')");

                            // Route 1: North Campus Express
                            db.run("INSERT INTO routes (id, name, description) VALUES (1, 'North Campus Express', 'Fastest route to North Campus')");
                            db.run("INSERT INTO stops (id, name, latitude, longitude) VALUES (1, 'Main Gate', 51.500, -0.095)");
                            db.run("INSERT INTO stops (id, name, latitude, longitude) VALUES (2, 'Main Library', 51.505, -0.09)");
                            db.run("INSERT INTO stops (id, name, latitude, longitude) VALUES (3, 'Science Block', 51.510, -0.08)");
                            db.run("INSERT INTO stops (id, name, latitude, longitude) VALUES (4, 'North Campus Hall', 51.516, -0.075)");
                            db.run("INSERT INTO route_stops (route_id, stop_id, sequence_order) VALUES (1, 1, 1)");
                            db.run("INSERT INTO route_stops (route_id, stop_id, sequence_order) VALUES (1, 2, 2)");
                            db.run("INSERT INTO route_stops (route_id, stop_id, sequence_order) VALUES (1, 3, 3)");
                            db.run("INSERT INTO route_stops (route_id, stop_id, sequence_order) VALUES (1, 4, 4)");

                            // Route 2: South Campus Shuttle
                            db.run("INSERT INTO routes (id, name, description) VALUES (2, 'South Campus Shuttle', 'Connects South Campus buildings')");
                            db.run("INSERT INTO stops (id, name, latitude, longitude) VALUES (5, 'Sports Complex', 51.498, -0.092)");
                            db.run("INSERT INTO stops (id, name, latitude, longitude) VALUES (6, 'Cafeteria', 51.496, -0.097)");
                            db.run("INSERT INTO stops (id, name, latitude, longitude) VALUES (7, 'Admin Office', 51.494, -0.102)");
                            db.run("INSERT INTO route_stops (route_id, stop_id, sequence_order) VALUES (2, 5, 1)");
                            db.run("INSERT INTO route_stops (route_id, stop_id, sequence_order) VALUES (2, 6, 2)");
                            db.run("INSERT INTO route_stops (route_id, stop_id, sequence_order) VALUES (2, 7, 3)");

                            // BUS-001 on Route 1, BUS-002 on Route 2
                            db.run("INSERT INTO trips (id, vehicle_id, route_id) VALUES (1, 1, 1)");
                            db.run("INSERT INTO trips (id, vehicle_id, route_id) VALUES (2, 2, 2)");

                            // Passengers
                            db.run("INSERT INTO passengers (id, name, card_uid, role) VALUES (1, 'John Doe', 'CARD123', 'student')");
                            db.run("INSERT INTO passengers (id, name, card_uid, role) VALUES (2, 'Jane Smith', 'CARD456', 'employee')");
                            db.run("INSERT INTO passengers (id, name, card_uid, role) VALUES (3, 'Alice Brown', 'CARD789', 'student')");
                            db.run("INSERT INTO passengers (id, name, card_uid, role) VALUES (4, 'Bob Wilson', 'CARD101', 'employee')");
                            db.run("INSERT INTO passengers (id, name, card_uid, role) VALUES (5, 'Charlie Davis', 'CARD202', 'student')");

                            // 5 passengers on BUS-001 (Trip 1), 2 on BUS-002 (Trip 2)
                            db.run("INSERT INTO passenger_checkins (trip_id, passenger_id) VALUES (1, 1)");
                            db.run("INSERT INTO passenger_checkins (trip_id, passenger_id) VALUES (1, 2)");
                            db.run("INSERT INTO passenger_checkins (trip_id, passenger_id) VALUES (1, 3)");
                            db.run("INSERT INTO passenger_checkins (trip_id, passenger_id) VALUES (1, 4)");
                            db.run("INSERT INTO passenger_checkins (trip_id, passenger_id) VALUES (1, 5)");
                            db.run("INSERT INTO passenger_checkins (trip_id, passenger_id) VALUES (2, 2)");
                            db.run("INSERT INTO passenger_checkins (trip_id, passenger_id) VALUES (2, 3)");

                            console.log('Sample data seeded');

                        });
                    }
                });
            }
        });
    }
});

module.exports = db;
