document.getElementById('btn-checkin').addEventListener('click', async () => {
    const cardUid = document.getElementById('card-id').value;
    const tripId = document.getElementById('trip-select').value;
    const msgBox = document.getElementById('response-msg');

    msgBox.classList.remove('hidden', 'success', 'error');
    msgBox.innerText = 'Scanning...';

    try {
        const response = await fetch('/api/checkin', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ card_uid: cardUid, trip_id: parseInt(tripId) })
        });

        const data = await response.json();

        if (response.ok) {
            msgBox.innerText = data.message;
            msgBox.classList.add('success');
        } else {
            msgBox.innerText = data.error || 'Check-in failed';
            msgBox.classList.add('error');
        }
    } catch (err) {
        msgBox.innerText = 'Server error';
        msgBox.classList.add('error');
    }
});
