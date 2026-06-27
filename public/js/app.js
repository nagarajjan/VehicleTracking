document.addEventListener('DOMContentLoaded', () => {
    console.log('App Initialized');
    const map = L.map('map').setView([51.505, -0.09], 13);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '© OpenStreetMap contributors'
    }).addTo(map);

    const vehicles = {};
    const markers = {};
    const routesData = [];
    const stopsData = [];
    const routeStopsData = [];
    
    const routePolylines = {};
    const stopMarkers = {};
    
    let isBuildingRoute = false;
    let newRouteStops = [];

    const vehicleList = document.getElementById('vehicle-list');
    const routeList = document.getElementById('route-list');
    const vehicleSelect = document.getElementById('assign-vehicle');
    const routeSelect = document.getElementById('assign-route');

    // UI Tab Switching
    const hideAllTabs = () => {
        ['fleet-view', 'route-view', 'passengers-view', 'reports-view', 'analytics-view'].forEach(id => {
            const el = document.getElementById(id);
            if(el) el.classList.add('hidden');
        });
        ['tab-fleet', 'tab-routes', 'tab-passengers', 'tab-reports', 'tab-analytics'].forEach(id => {
            document.getElementById(id).classList.remove('active');
        });
    };

    document.getElementById('tab-fleet').onclick = () => { hideAllTabs(); document.getElementById('fleet-view').classList.remove('hidden'); document.getElementById('tab-fleet').classList.add('active'); };
    document.getElementById('tab-routes').onclick = () => { hideAllTabs(); document.getElementById('route-view').classList.remove('hidden'); document.getElementById('tab-routes').classList.add('active'); };
    document.getElementById('tab-passengers').onclick = () => { hideAllTabs(); document.getElementById('passengers-view').classList.remove('hidden'); document.getElementById('tab-passengers').classList.add('active'); loadPassengers(); };
    document.getElementById('tab-reports').onclick = () => { hideAllTabs(); document.getElementById('reports-view').classList.remove('hidden'); document.getElementById('tab-reports').classList.add('active'); loadReportVehicles(); };
    document.getElementById('tab-analytics').onclick = () => { hideAllTabs(); document.getElementById('analytics-view').classList.remove('hidden'); document.getElementById('tab-analytics').classList.add('active'); loadAnalytics(); };

    const loadPassengers = async () => {
        try {
            const res = await fetch('/api/passengers');
            const passengers = await res.json();
            const list = document.getElementById('passenger-list');
            list.innerHTML = '';
            
            if (passengers.length === 0) {
                list.innerHTML = '<p style="color:var(--text-dim);">No registered passengers found.</p>';
                return;
            }

            passengers.forEach(p => {
                const card = document.createElement('div');
                card.className = 'vehicle-card'; // Reuse vehicle-card styles
                card.innerHTML = `
                    <div style="display: flex; justify-content: space-between; align-items: start;">
                        <h3 style="margin:0 0 5px 0;">${p.name}</h3>
                        <span class="badge" style="background:#334155;">${(p.role || 'Unknown').toUpperCase()}</span>
                    </div>
                    <div style="font-family: monospace; font-size:0.9rem; color:var(--primary); margin-bottom: 10px;">UID: ${p.card_uid}</div>
                    ${p.current_bus ? `
                        <div style="background: rgba(34, 197, 94, 0.1); border: 1px solid var(--success); padding: 5px 10px; border-radius: 4px; font-size: 0.8rem; color: var(--success);">
                            <strong>Boarded:</strong> ${p.current_bus} (${p.current_route || 'Unknown Route'})
                        </div>
                    ` : '<div style="font-size:0.8rem; color:var(--text-dim);">Not currently boarded</div>'}
                `;
                list.appendChild(card);
            });
        } catch (e) {
            console.error('Failed to load passengers', e);
            document.getElementById('passenger-list').innerHTML = '<p style="color:var(--danger);">Error loading passengers.</p>';
        }
    };
    
    document.getElementById('tab-analytics').onclick = () => {
        hideAllTabs();
        document.getElementById('analytics-view').classList.remove('hidden');
        document.getElementById('tab-analytics').classList.add('active');
        loadAnalytics();
    };

    let chartInstance = null;
    const loadAnalytics = async () => {
        try {
            // Load Regression Model
            const regRes = await fetch('/api/analytics/regression');
            const regData = await regRes.json();
            if (regData.dataPoints > 0) {
                document.getElementById('regression-formula').innerText = regData.formula.replace('m', regData.m).replace('c', regData.c);
                document.getElementById('regression-details').innerText = `Based on ${regData.dataPoints} passenger journeys.`;
            } else {
                document.getElementById('regression-formula').innerText = "Not enough data points yet.";
            }

            // Load Utilization Chart
            const utilRes = await fetch('/api/analytics/utilization');
            const utilData = await utilRes.json();
            
            const labels = utilData.map(d => d.date).reverse();
            const data = utilData.map(d => d.passengers).reverse();
            
            const ctx = document.getElementById('utilizationChart').getContext('2d');
            if (chartInstance) chartInstance.destroy();
            chartInstance = new Chart(ctx, {
                type: 'line',
                data: {
                    labels: labels,
                    datasets: [{
                        label: 'Total Passengers',
                        data: data,
                        borderColor: '#6366f1',
                        backgroundColor: 'rgba(99, 102, 241, 0.2)',
                        borderWidth: 2,
                        fill: true,
                        tension: 0.3
                    }]
                },
                options: {
                    responsive: true,
                    scales: {
                        y: { beginAtZero: true, grid: { color: '#334155' }, ticks: { color: '#94a3b8' } },
                        x: { grid: { color: '#334155' }, ticks: { color: '#94a3b8' } }
                    },
                    plugins: { legend: { labels: { color: '#94a3b8' } } }
                }
            });

            // Load Volume by Day Chart
            const dayRes = await fetch('/api/analytics/volume-by-day');
            const dayData = await dayRes.json();
            const dayCtx = document.getElementById('dayChart').getContext('2d');
            if (window.dayChartInstance) window.dayChartInstance.destroy();
            window.dayChartInstance = new Chart(dayCtx, {
                type: 'bar',
                data: {
                    labels: dayData.map(d => d.day),
                    datasets: [{
                        label: 'Total Passengers',
                        data: dayData.map(d => d.passengers),
                        backgroundColor: 'rgba(56, 189, 248, 0.6)',
                        borderColor: '#38bdf8',
                        borderWidth: 1
                    }]
                },
                options: {
                    responsive: true,
                    scales: {
                        y: { beginAtZero: true, grid: { color: '#334155' }, ticks: { color: '#94a3b8' } },
                        x: { grid: { display: false }, ticks: { color: '#94a3b8' } }
                    },
                    plugins: { legend: { display: false } }
                }
            });

            // Load Volume by Session Chart
            const sessionRes = await fetch('/api/analytics/volume-by-session');
            const sessionData = await sessionRes.json();
            const sessionCtx = document.getElementById('sessionChart').getContext('2d');
            if (window.sessionChartInstance) window.sessionChartInstance.destroy();
            window.sessionChartInstance = new Chart(sessionCtx, {
                type: 'doughnut',
                data: {
                    labels: sessionData.map(d => d.session_name),
                    datasets: [{
                        data: sessionData.map(d => d.passengers),
                        backgroundColor: [
                            'rgba(250, 204, 21, 0.6)', // Morning (Yellow)
                            'rgba(249, 115, 22, 0.6)', // Afternoon (Orange)
                            'rgba(168, 85, 247, 0.6)', // Evening (Purple)
                            'rgba(30, 58, 138, 0.6)'   // Night (Dark Blue)
                        ],
                        borderColor: '#0f172a',
                        borderWidth: 2
                    }]
                },
                options: {
                    responsive: true,
                    plugins: { legend: { position: 'right', labels: { color: '#94a3b8' } } }
                }
            });

        } catch (e) { console.error("Failed to load analytics", e); }
    };

    const updateVehicleUI = (id) => {
        const vehicle = vehicles[id];
        if (!vehicle || !vehicle.plate) return;

        let card = document.getElementById(`vehicle-${id}`);
        if (!card) {
            card = document.createElement('div');
            card.id = `vehicle-${id}`;
            card.className = 'vehicle-card';
            card.onclick = () => {
                showPassengerList(id);
                if (vehicle.route_id) {
                    toggleRouteDisplay(vehicle.route_id, routeStopsData, stopsData, true);
                }
            };
            vehicleList.appendChild(card);
        }

        const isMoving = (vehicle.speed || 0) > 0;
        card.innerHTML = `
            <div style="display: flex; justify-content: space-between; align-items: start;">
                <h3>${vehicle.plate}</h3>
                <span class="badge ${isMoving ? 'badge-success' : 'badge-danger'}">${isMoving ? 'Moving' : 'Idle'}</span>
            </div>
            <p style="font-size: 0.8rem; margin: 2px 0 10px 0; color: var(--text-dim);">${vehicle.model || 'Unknown Model'}</p>
            
            ${vehicle.route_name ? `
                <div style="background: rgba(99, 102, 241, 0.1); border: 1px solid var(--primary); padding: 5px 10px; border-radius: 4px; margin-bottom: 10px; font-size: 0.8rem;">
                    <span style="color: var(--primary); font-weight: 600;">Route:</span> ${vehicle.route_name}
                </div>
            ` : ''}

            <div class="stats-grid">
                <div class="stat-item">Speed: <span>${vehicle.speed || 0} km/h</span></div>
                <div class="stat-item">Passengers: <span>${vehicle.passenger_count || 0}</span></div>
            </div>

            <div style="margin-top: 10px; display: flex; gap: 0.5rem;">
                ${vehicle.trip_id ? 
                    `<button class="primary-btn" style="background:var(--danger); padding:4px 8px; font-size:0.7rem;" onclick="event.stopPropagation(); endTrip(${id})">End Trip</button>` :
                    `<button class="primary-btn" style="background:var(--success); padding:4px 8px; font-size:0.7rem;" onclick="event.stopPropagation(); startTripPrompt(${id})">Start Trip</button>`
                }
            </div>
        `;

        if (vehicle.latitude && vehicle.longitude) {
            const latlng = [vehicle.latitude, vehicle.longitude];
            if (markers[id]) {
                markers[id].setLatLng(latlng);
            } else {
                markers[id] = L.marker(latlng).addTo(map)
                    .bindPopup(`<b>${vehicle.plate}</b><br>Route: ${vehicle.route_name || 'None'}`)
                    .on('click', () => showPassengerList(id));
            }
        }
    };

    const showPassengerList = async (vehicleId) => {
        try {
            const res = await fetch(`/api/vehicles/${vehicleId}/passengers`);
            const list = await res.json();
            const details = document.getElementById('passenger-details');
            const info = document.getElementById('passenger-info');
            const items = document.getElementById('passenger-list-items');
            
            details.classList.remove('hidden');
            info.innerHTML = `<strong>Bus:</strong> ${vehicles[vehicleId].plate} (${list.length} on board)`;
            items.innerHTML = list.map(p => `<li>${p.name} <small>(${p.card_uid})</small></li>`).join('');
        } catch (e) { console.error('Failed to load passengers', e); }
    };

    document.getElementById('btn-close-details').onclick = () => {
        document.getElementById('passenger-details').classList.add('hidden');
    };

    document.getElementById('btn-assign').onclick = async () => {
        const vehicle_id = vehicleSelect.value;
        const route_id = routeSelect.value;
        if (!vehicle_id || !route_id) return alert('Select both a Bus and a Route');

        try {
            const res = await fetch('/api/trips', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ vehicle_id, route_id })
            });
            if (res.ok) {
                alert(`Bus assigned successfully!`);
                location.reload();
            } else {
                alert('Failed to assign bus');
            }
        } catch (e) { alert('Assignment failed'); }
    };


    const renderRoutes = (data) => {
        routeList.innerHTML = '';
        routeSelect.innerHTML = '<option value="">Select Route...</option>';
        if (!data.routes) return;
        data.routes.forEach(r => {
            const card = document.createElement('div');
            card.className = 'route-card';
            card.innerHTML = `
                <div style="display: flex; justify-content: space-between;">
                    <strong>${r.name}</strong>
                    <div>
                        <span style="font-size: 0.7rem; color: var(--text-dim); margin-right: 5px;">${vehiclesOnRoute(r.id)} buses</span>
                        <button class="edit-route-btn" style="background:transparent; border:1px solid var(--primary); color:var(--primary); font-size:0.7rem; border-radius:4px; cursor:pointer;">Edit</button>
                    </div>
                </div>
                <small>${r.description || ''}</small>
            `;
            card.onclick = (e) => {
                if (e.target.classList.contains('edit-route-btn')) {
                    editRoute(r, data.routeStops, data.stops);
                } else {
                    toggleRouteDisplay(r.id, r.name, data.routeStops, data.stops);
                }
            };
            routeList.appendChild(card);
            
            const opt = document.createElement('option');
            opt.value = r.id;
            opt.innerText = r.name;
            routeSelect.appendChild(opt);
        });
    };

    const vehiclesOnRoute = (routeId) => {
        return Object.values(vehicles).filter(v => v.route_id === routeId).length;
    };

    const toggleRouteDisplay = (routeId, routeName, routeStops, allStopsArray, forceOn = false) => {
        if (routePolylines[routeId] && !forceOn) {
            map.removeLayer(routePolylines[routeId]);
            delete routePolylines[routeId];
            routeStops.filter(rs => rs.route_id === routeId).forEach(rs => {
                if (stopMarkers[rs.stop_id]) {
                    map.removeLayer(stopMarkers[rs.stop_id]);
                    delete stopMarkers[rs.stop_id];
                }
            });
            return;
        }

        const stopsInRoute = routeStops.filter(rs => rs.route_id === routeId)
            .map(rs => allStopsArray.find(s => s.id === rs.stop_id))
            .filter(s => s);
        
        const latlngs = stopsInRoute.map(s => [s.latitude, s.longitude]);
        if (latlngs.length < 2) return;

        if (routePolylines[routeId]) map.removeLayer(routePolylines[routeId]);
        routePolylines[routeId] = L.polyline(latlngs, { color: '#6366f1', weight: 5, opacity: 0.6 })
            .addTo(map)
            .bindTooltip(routeName, { permanent: true, direction: 'center', className: 'route-tooltip' });

        stopsInRoute.forEach(s => {
            if (stopMarkers[s.id]) map.removeLayer(stopMarkers[s.id]);
            stopMarkers[s.id] = L.circleMarker([s.latitude, s.longitude], { radius: 8, color: 'white', fillColor: '#6366f1', fillOpacity: 1 })
                .addTo(map)
                .bindPopup(`<b>Stop: ${s.name}</b><br><button class="eta-btn" onclick="window.checkETA(${s.id})">Check arrival time</button>`);
        });

        if (!forceOn) map.fitBounds(routePolylines[routeId].getBounds());
    };

    window.checkETA = async (stopId) => {
        try {
            const res = await fetch(`/api/eta?stop_id=${stopId}`);
            const data = await res.json();
            alert(`Estimated arrival at stop: ${data.etaMinutes} minutes`);
        } catch (e) { alert('No active buses on this route'); }
    };

    // WebSocket Connection
    const connectWS = () => {
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const ws = new WebSocket(`${protocol}//${window.location.host}`);

        ws.onopen = () => {
            const dot = document.querySelector('.dot');
            if (dot) dot.style.background = '#22c55e';
            document.querySelector('#status-indicator span').innerText = 'System Live';
        };

        ws.onmessage = (event) => {
            const message = JSON.parse(event.data);
            if (message.type === 'initial_data') {
                vehicleSelect.innerHTML = '<option value="">Select Bus...</option>';
                message.vehicles.forEach(v => {
                    vehicles[v.id] = v;
                    updateVehicleUI(v.id);
                    
                    const opt = document.createElement('option');
                    opt.value = v.id;
                    opt.innerText = v.plate;
                    vehicleSelect.appendChild(opt);
                });
                routesData.push(...message.routes);
                stopsData.push(...message.stops);
                routeStopsData.push(...message.routeStops);
                renderRoutes(message);
            } else if (message.type === 'telemetry_update' || message.type === 'passenger_update') {
                if (vehicles[message.vehicle_id]) {
                    Object.assign(vehicles[message.vehicle_id], message);
                    updateVehicleUI(message.vehicle_id);
                }
            } else if (message.type === 'checkin_event') {
                // Refresh passenger list if the passengers tab is active
                if (document.getElementById('tab-passengers').classList.contains('active')) {
                    loadPassengers();
                }
                // Refresh passenger details if the specific vehicle is being viewed
                const details = document.getElementById('passenger-details');
                if (!details.classList.contains('hidden')) {
                    showPassengerList(message.vehicle_id);
                }
            }
        };

        ws.onclose = () => {
            document.querySelector('.dot').style.background = '#ef4444';
            document.querySelector('#status-indicator span').innerText = 'Offline - Reconnecting...';
            setTimeout(connectWS, 3000);
        };
    };

    connectWS();

    document.getElementById('btn-search').onclick = async () => {
        const uid = document.getElementById('passenger-search').value.trim();
        if (!uid) return;

        try {
            const res = await fetch(`/api/passengers/search?card_uid=${uid}`);
            if (!res.ok) {
                const err = await res.json();
                alert(err.error || 'Passenger not found');
                return;
            }
            const data = await res.json();
            
            // If they are on a bus, highlight it
            if (data.vehicle_id) {
                showPassengerList(data.vehicle_id);
                // Also fly to the bus on map
                if (markers[data.vehicle_id]) {
                    map.flyTo(markers[data.vehicle_id].getLatLng(), 15);
                    markers[data.vehicle_id].openPopup();
                }
                alert(`Found! ${data.name} is currently on ${data.plate}`);
            } else {
                alert(`Found! ${data.name} is registered but not currently on any bus.`);
            }
        } catch (e) {
            alert('Error searching for passenger');
        }
    };

    window.startTripPrompt = (vehicleId) => {
        const routeId = prompt("Enter Route ID for this trip (leave empty for no specific route):");
        startTrip(vehicleId, routeId);
    };

    window.startTrip = async (vehicleId, routeId) => {
        await fetch('/api/trips', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ vehicle_id: vehicleId, route_id: routeId || null })
        });
        // We rely on WS for UI update, but let's refresh just in case
    };

    window.endTrip = async (vehicleId) => {
        await fetch('/api/trips/end', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ vehicle_id: vehicleId })
        });
    };

    const loadReportVehicles = () => {
        const sel = document.getElementById('report-vehicle');
        sel.innerHTML = '<option value="">All Vehicles</option>';
        Object.values(vehicles).forEach(v => {
            const opt = document.createElement('option');
            opt.value = v.id;
            opt.innerText = v.plate;
            sel.appendChild(opt);
        });
    };

    document.getElementById('btn-run-report').onclick = async () => {
        const vehicleId = document.getElementById('report-vehicle').value;
        const start = document.getElementById('report-start').value;
        const end = document.getElementById('report-end').value;

        const res = await fetch(`/api/reports?vehicle_id=${vehicleId}&start_date=${start}&end_date=${end}`);
        const data = await res.json();
        
        const body = document.getElementById('report-table-body');
        body.innerHTML = data.map(r => `
            <tr style="border-bottom:1px solid #334155;">
                <td style="padding:10px;">${new Date(r.checkin_time).toLocaleString()}</td>
                <td style="padding:10px;">${r.passenger_name}</td>
                <td style="padding:10px;">${r.plate}</td>
                <td style="padding:10px;">${r.route_name}</td>
                <td style="padding:10px;">${r.distance_km ? r.distance_km.toFixed(2) : '-'}</td>
                <td style="padding:10px;">${r.fare ? '$' + r.fare.toFixed(2) : '-'}</td>
            </tr>
        `).join('');
    };

    window.exportReport = () => {
        const table = document.querySelector("#reports-view table");
        let csv = [];
        for (let row of table.rows) {
            let cols = Array.from(row.cells).map(c => `"${c.innerText}"`);
            csv.push(cols.join(","));
        }
        const blob = new Blob([csv.join("\n")], { type: 'text/csv' });
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'journey_report.csv';
        a.click();
    };

    // Modals
    document.getElementById('btn-add-vehicle').onclick = () => {
        document.getElementById('modal-vehicle').classList.remove('hidden');
    };
    document.getElementById('btn-cancel-vehicle').onclick = () => {
        document.getElementById('modal-vehicle').classList.add('hidden');
    };
    document.getElementById('btn-save-vehicle').onclick = async () => {
        const payload = {
            plate: document.getElementById('veh-plate').value,
            model: document.getElementById('veh-model').value,
            brand: document.getElementById('veh-brand').value,
            capacity: document.getElementById('veh-capacity').value
        };
        if(!payload.plate) return alert('Plate is required');
        await fetch('/api/vehicles', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        location.reload();
    };

    document.getElementById('btn-add-passenger').onclick = () => {
        document.getElementById('modal-passenger').classList.remove('hidden');
    };
    document.getElementById('btn-cancel-passenger').onclick = () => {
        document.getElementById('modal-passenger').classList.add('hidden');
    };
    document.getElementById('btn-save-passenger').onclick = async () => {
        const payload = {
            name: document.getElementById('pass-name').value,
            card_uid: document.getElementById('pass-card').value,
            role: document.getElementById('pass-role').value
        };
        if(!payload.name || !payload.card_uid) return alert('Name and Card UID are required');
        
        try {
            const res = await fetch('/api/passengers', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            if (!res.ok) {
                const data = await res.json();
                alert(data.error || 'Failed to register passenger');
            } else {
                alert('Passenger registered successfully!');
                document.getElementById('modal-passenger').classList.add('hidden');
                document.getElementById('pass-name').value = '';
                document.getElementById('pass-card').value = '';
            }
        } catch (e) {
            alert('Error registering passenger');
        }
    };

    let routeBuilderMode = null; // 'start', 'end', 'stops', or null
    let editingRouteId = null;
    let editRoutePolyline = null;
    let editRouteStopsData = [];

    const drawEditPolyline = (routeName) => {
        if (editRoutePolyline) map.removeLayer(editRoutePolyline);
        const latlngs = editRouteStopsData.map(s => [s.latitude, s.longitude]);
        if (latlngs.length >= 2) {
            editRoutePolyline = L.polyline(latlngs, { color: '#ec4899', weight: 5, opacity: 0.8, dashArray: '10, 10' })
                .addTo(map);
            if (routeName) {
                editRoutePolyline.bindTooltip(routeName, { permanent: true, direction: 'center', className: 'route-tooltip' });
            }
        }
    };

    let editRouteStopMarkers = [];

    const drawEditStops = () => {
        editRouteStopMarkers.forEach(m => map.removeLayer(m));
        editRouteStopMarkers = [];
        
        editRouteStopsData.forEach((s, index) => {
            let color = '#6366f1';
            let label = `Stop: ${s.name}`;
            if (index === 0) { color = '#22c55e'; label = `Start: ${s.name}`; }
            else if (index === editRouteStopsData.length - 1 && editRouteStopsData.length > 1) { color = '#ef4444'; label = `End: ${s.name}`; }

            const m = L.circleMarker([s.latitude, s.longitude], { radius: 6, color: 'white', fillColor: color, fillOpacity: 1 })
                .addTo(map).bindPopup(label);
            editRouteStopMarkers.push(m);
        });
    };

    // Advanced Route Builder
    const updateStopCount = () => {
        const el = document.getElementById('stop-count');
        if(el) el.innerText = newRouteStops.length;
    };
    
    document.getElementById('btn-create-route').onclick = () => {
        document.getElementById('route-builder-panel').classList.remove('hidden');
        newRouteStops = [];
        editRouteStopsData = [];
        routeBuilderMode = null;
        editingRouteId = null;
        if (editRoutePolyline) map.removeLayer(editRoutePolyline);
        editRouteStopMarkers.forEach(m => map.removeLayer(m));
        editRouteStopMarkers = [];
        document.getElementById('route-name').value = '';
        document.getElementById('route-desc').value = '';
        document.getElementById('route-start').value = '';
        document.getElementById('route-end').value = '';
        document.getElementById('btn-add-stops').innerText = '+ Add Stops on Map';
        updateStopCount();
    };

    window.editRoute = (route, routeStopsData, allStopsData) => {
        document.getElementById('route-builder-panel').classList.remove('hidden');
        editingRouteId = route.id;
        routeBuilderMode = null;
        
        document.getElementById('route-name').value = route.name || '';
        document.getElementById('route-desc').value = route.description || '';
        document.getElementById('route-start').value = route.start_point || '';
        document.getElementById('route-end').value = route.end_point || '';
        
        const myStops = routeStopsData.filter(rs => rs.route_id === route.id)
                            .sort((a,b) => a.sequence_order - b.sequence_order)
                            .map(rs => allStopsData.find(s => s.id === rs.stop_id))
                            .filter(s => s);
        
        newRouteStops = myStops.map(s => s.id);
        editRouteStopsData = myStops;
        updateStopCount();
        
        document.getElementById('btn-add-stops').innerText = 'Clear & Re-pick Stops';
        
        drawEditStops();
        
        drawEditPolyline(route.name);
    };
    
    document.getElementById('btn-cancel-route').onclick = () => {
        document.getElementById('route-builder-panel').classList.add('hidden');
        routeBuilderMode = null;
        if (editRoutePolyline) map.removeLayer(editRoutePolyline);
        editRouteStopMarkers.forEach(m => map.removeLayer(m));
        editRouteStopMarkers = [];
    };

    document.getElementById('btn-set-start').onclick = () => {
        routeBuilderMode = 'start';
        alert("Click on the map to set the Start Point.");
    };

    document.getElementById('btn-set-end').onclick = () => {
        routeBuilderMode = 'end';
        alert("Click on the map to set the End Point.");
    };

    document.getElementById('btn-add-stops').onclick = () => {
        if (editingRouteId && document.getElementById('btn-add-stops').innerText.includes('Clear')) {
            newRouteStops = [];
            editRouteStopsData = [];
            if (editRoutePolyline) map.removeLayer(editRoutePolyline);
            editRouteStopMarkers.forEach(m => map.removeLayer(m));
            editRouteStopMarkers = [];
            updateStopCount();
            document.getElementById('btn-add-stops').innerText = '+ Add Stops on Map';
            alert("Existing stops cleared. Click map to add new stops.");
        } else {
            alert("Click on the map to add intermediate stops.");
        }
        routeBuilderMode = 'stops';
    };

    map.on('click', async (e) => {
        if (!routeBuilderMode) return;
        
        let promptText = "";
        if (routeBuilderMode === 'start') promptText = "Enter Start Point Name:";
        else if (routeBuilderMode === 'end') promptText = "Enter End Point Name:";
        else promptText = "Enter Stop Name:";

        const name = prompt(promptText);
        if (!name) return;

        L.circleMarker(e.latlng, { 
            radius: 6, 
            color: 'white', 
            fillColor: routeBuilderMode==='start' ? '#22c55e' : (routeBuilderMode==='end' ? '#ef4444' : '#6366f1'), 
            fillOpacity: 1 
        }).addTo(map).bindPopup(name).openPopup();

        if (routeBuilderMode === 'start') {
            document.getElementById('route-start').value = name;
            routeBuilderMode = null;
        } else if (routeBuilderMode === 'end') {
            document.getElementById('route-end').value = name;
            routeBuilderMode = null;
        } else if (routeBuilderMode === 'stops') {
            const res = await fetch('/api/stops', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name, latitude: e.latlng.lat, longitude: e.latlng.lng })
            });
            const stop = await res.json();
            newRouteStops.push(stop.id);
            editRouteStopsData.push({ id: stop.id, name, latitude: e.latlng.lat, longitude: e.latlng.lng });
            const currentRouteName = document.getElementById('route-name').value || 'New Route';
            drawEditStops();
            drawEditPolyline(currentRouteName);
            updateStopCount();
        }
    });

    document.getElementById('btn-save-route').onclick = async () => {
        const payload = {
            name: document.getElementById('route-name').value,
            description: document.getElementById('route-desc').value,
            start_point: document.getElementById('route-start').value,
            end_point: document.getElementById('route-end').value,
            stops: newRouteStops
        };
        if(!payload.name) return alert('Route name is required');
        
        const url = editingRouteId ? `/api/routes/${editingRouteId}` : '/api/routes';
        const method = editingRouteId ? 'PUT' : 'POST';
        
        await fetch(url, {
            method: method,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        location.reload();
    };
});
