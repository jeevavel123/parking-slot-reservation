/**
 * ParkEase - Smart Multi-Location Parking Slot Reservation System
 * Secure REST API Client, Validation, Fee Calculator, QR Ticket & Dashboards
 */
(function () {
  'use strict';

  const TOKEN_KEY = 'parkease_auth_token';

  const state = {
    user: null,
    token: localStorage.getItem(TOKEN_KEY) || null,
    locations: [],
    slots: [],
    stats: { total: 0, available: 0, booked: 0 },
    selectedLocationId: 'all',
    selectedDate: getLocalDateString(0),
    selectedTime: getCurrentTimeHHMM(),
    selectedDuration: 2,
    statusFilter: 'all',
    typeFilter: 'all',
    userBookings: [],
    userHistoryFilter: 'all',
    lookupResults: [],
    adminData: null,
    adminSlotLocationFilter: 'all',
    adminBookingFilter: 'all'
  };

  /* ========================================================================
     DATE / TIME / FORMAT HELPERS (LOCAL TIMEZONE SAFE)
     ======================================================================== */

  function getLocalDateString(daysAhead = 0) {
    const d = new Date();
    d.setDate(d.getDate() + daysAhead);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function getCurrentTimeHHMM() {
    const now = new Date();
    const h = String(now.getHours()).padStart(2, '0');
    const m = String(now.getMinutes()).padStart(2, '0');
    return `${h}:${m}`;
  }

  function formatTime12Hr(time24) {
    if (!time24 || !time24.includes(':')) return '';
    const [rawH, minutes] = time24.split(':');
    let h = parseInt(rawH, 10);
    if (Number.isNaN(h)) return time24;
    const ampm = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
    return `${String(h).padStart(2, '0')}:${minutes} ${ampm}`;
  }

  function formatMoney(amount) {
    const n = Number(amount || 0);
    return `₹${Number.isInteger(n) ? n : n.toFixed(2)}`;
  }

  function validateLocalDateTimeNotPast(dateStr, timeStr) {
    if (!dateStr || !timeStr) return 'Date and start time are required.';
    const partsD = dateStr.split('-').map(Number);
    const partsT = timeStr.split(':').map(Number);
    if (partsD.length !== 3 || partsT.length !== 2) return 'Invalid date or time format.';
    const target = new Date(partsD[0], partsD[1] - 1, partsD[2], partsT[0], partsT[1], 0, 0);
    const graceNow = new Date(Date.now() - 2 * 60 * 1000);
    if (target < graceNow) {
      return 'Selected date and time cannot be in the past.';
    }
    const maxDate = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000);
    if (target > maxDate) {
      return 'Reservations can only be scheduled up to 90 days in advance.';
    }
    return null;
  }

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  /* ========================================================================
     API CLIENT & ERROR HANDLING
     ======================================================================== */

  async function apiRequest(path, options = {}) {
    const headers = Object.assign({}, options.headers || {});
    if (options.body && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }
    if (state.token) {
      headers['Authorization'] = `Bearer ${state.token}`;
    }

    let response;
    try {
      response = await fetch(path, {
        method: options.method || 'GET',
        headers,
        body: options.body ? JSON.stringify(options.body) : undefined
      });
      hideServerBanner();
    } catch (networkErr) {
      showServerBanner('Cannot reach ParkEase server. Make sure the backend is running via start.bat or start.ps1.');
      throw new Error('Unable to connect to the ParkEase server.');
    }

    let data = {};
    const contentType = response.headers.get('Content-Type') || '';
    if (contentType.includes('application/json')) {
      try {
        data = await response.json();
      } catch (e) {
        data = {};
      }
    }

    if (!response.ok) {
      if (response.status === 401 && state.token && !path.includes('/login')) {
        clearAuthSession();
      }
      const errMsg = data.error || `Request failed (${response.status})`;
      const err = new Error(errMsg);
      err.status = response.status;
      err.code = data.code || 'API_ERROR';
      throw err;
    }

    return data;
  }

  function showServerBanner(msg) {
    const banner = document.getElementById('serverErrorBanner');
    const msgEl = document.getElementById('serverErrorMessage');
    if (banner && msgEl) {
      msgEl.textContent = msg;
      banner.classList.remove('hidden');
    }
  }

  function hideServerBanner() {
    document.getElementById('serverErrorBanner')?.classList.add('hidden');
  }

  /* ========================================================================
     TOAST NOTIFICATIONS
     ======================================================================== */

  function showToast(message, type = 'info') {
    const container = document.getElementById('toastContainer');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;

    let icon = 'ℹ️';
    if (type === 'success') icon = '✅';
    else if (type === 'error') icon = '⚠️';

    const iconSpan = document.createElement('span');
    iconSpan.textContent = icon;
    const textSpan = document.createElement('span');
    textSpan.textContent = String(message);
    toast.appendChild(iconSpan);
    toast.appendChild(textSpan);

    container.appendChild(toast);

    setTimeout(() => {
      toast.style.animation = 'slideOutToast 0.3s forwards ease';
      setTimeout(() => toast.remove(), 300);
    }, 3400);
  }

  /* ========================================================================
     SESSION & AUTHENTICATION STATE
     ======================================================================== */

  function setAuthSession(token, user) {
    state.token = token;
    state.user = user;
    try {
      localStorage.setItem(TOKEN_KEY, token);
    } catch (e) {
      console.warn('Could not store token in localStorage', e);
    }
    renderHeaderAuth();
  }

  function clearAuthSession() {
    state.token = null;
    state.user = null;
    state.userBookings = [];
    state.adminData = null;
    try {
      localStorage.removeItem(TOKEN_KEY);
    } catch (e) {
      // ignore
    }
    renderHeaderAuth();
  }

  async function restoreSession() {
    if (!state.token) {
      renderHeaderAuth();
      return;
    }
    try {
      const res = await apiRequest('/api/auth/me');
      state.user = res.user;
    } catch (e) {
      clearAuthSession();
    }
    renderHeaderAuth();
  }

  function renderHeaderAuth() {
    const area = document.getElementById('headerAuthArea');
    if (!area) return;

    if (state.user) {
      const roleLabel = state.user.role === 'admin' ? 'Admin' : 'Member';
      area.innerHTML = `
        <span class="user-pill" title="${escapeHtml(state.user.email)}">
          <span>${state.user.role === 'admin' ? '🛡️' : '👤'}</span>
          <span>${escapeHtml(state.user.name)} (${roleLabel})</span>
        </span>
        <button type="button" class="btn btn-outline btn-sm" id="headerLogoutBtn">Sign Out</button>
      `;
      document.getElementById('headerLogoutBtn')?.addEventListener('click', handleSignOut);
    } else {
      area.innerHTML = `<button type="button" class="btn btn-primary btn-sm" id="headerSignInBtn">Sign In / Register</button>`;
      document.getElementById('headerSignInBtn')?.addEventListener('click', () => switchView('userView'));
    }
  }

  async function handleSignOut() {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch (e) {
      // still clear local session
    }
    clearAuthSession();
    showToast('Signed out successfully.', 'info');
    refreshCurrentView();
  }

  /* ========================================================================
     VIEW NAVIGATION
     ======================================================================== */

  function switchView(viewId) {
    document.querySelectorAll('.view-section').forEach(v => v.classList.remove('active'));
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));

    const target = document.getElementById(viewId);
    if (target) target.classList.add('active');

    const tabMap = {
      slotsView: 'tabSlotsBtn',
      lookupView: 'tabLookupBtn',
      userView: 'tabUserBtn',
      adminView: 'tabAdminBtn'
    };
    const btnId = tabMap[viewId];
    if (btnId) document.getElementById(btnId)?.classList.add('active');

    refreshCurrentView(viewId);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function refreshCurrentView(explicitView) {
    const activeEl = document.querySelector('.view-section.active');
    const viewId = explicitView || (activeEl ? activeEl.id : 'slotsView');

    if (viewId === 'slotsView') {
      loadLocationsAndSlots();
    } else if (viewId === 'userView') {
      renderUserView();
    } else if (viewId === 'adminView') {
      renderAdminView();
    }
  }

  /* ========================================================================
     HOME VIEW: LOCATIONS & TIME-BASED AVAILABILITY
     ======================================================================== */

  async function loadLocationsAndSlots() {
    try {
      const locData = await apiRequest('/api/locations');
      state.locations = locData.locations || [];
      renderLocationsStrip();
      populateLocationSelects();
      await loadSlotsForWindow();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function renderLocationsStrip() {
    const strip = document.getElementById('locationsStrip');
    if (!strip) return;

    const totalSlotsAll = state.locations.reduce((s, l) => s + (l.totalSlots || 0), 0);
    const availNowAll = state.locations.reduce((s, l) => s + (l.availableNow || 0), 0);

    const allCard = `
      <button type="button" class="location-card ${state.selectedLocationId === 'all' ? 'active' : ''}" data-location-id="all">
        <div class="location-card-top">
          <span class="location-name">🌐 All Locations</span>
          <span class="location-rate-pill">${state.locations.length} Hubs</span>
        </div>
        <div class="location-addr">Browse available spaces across every parking hub</div>
        <div class="location-meta-row">
          <span class="text-green">${availNowAll} free now</span>
          <span>${totalSlotsAll} total slots</span>
        </div>
      </button>
    `;

    const locCards = state.locations.map(loc => `
      <button type="button" class="location-card ${state.selectedLocationId === loc.id ? 'active' : ''}" data-location-id="${escapeHtml(loc.id)}">
        <div class="location-card-top">
          <span class="location-name">📍 ${escapeHtml(loc.name)}</span>
          <span class="location-rate-pill">${formatMoney(loc.baseRate)}/hr</span>
        </div>
        <div class="location-addr">${escapeHtml(loc.address)}, ${escapeHtml(loc.city)}</div>
        <div class="location-meta-row">
          <span class="text-green">${loc.availableNow} free now</span>
          <span>${escapeHtml(loc.openHours)} • ${loc.totalSlots} slots</span>
        </div>
      </button>
    `).join('');

    strip.innerHTML = allCard + locCards;
  }

  function populateLocationSelects() {
    const filterLoc = document.getElementById('filterLocation');
    if (filterLoc) {
      const current = state.selectedLocationId;
      filterLoc.innerHTML = `<option value="all">All Locations</option>` +
        state.locations.map(l => `<option value="${escapeHtml(l.id)}">${escapeHtml(l.name)} (${escapeHtml(l.city)})</option>`).join('');
      filterLoc.value = current;
    }

    const newSlotLoc = document.getElementById('newSlotLocation');
    if (newSlotLoc) {
      const prev = newSlotLoc.value;
      newSlotLoc.innerHTML = state.locations.map(l => `<option value="${escapeHtml(l.id)}">${escapeHtml(l.name)}</option>`).join('');
      if (prev && state.locations.some(l => l.id === prev)) newSlotLoc.value = prev;
    }

    const adminFilterLoc = document.getElementById('adminSlotLocationFilter');
    if (adminFilterLoc) {
      adminFilterLoc.innerHTML = `<option value="all">All Locations</option>` +
        state.locations.map(l => `<option value="${escapeHtml(l.id)}">${escapeHtml(l.name)}</option>`).join('');
      adminFilterLoc.value = state.adminSlotLocationFilter;
    }
  }

  async function loadSlotsForWindow() {
    const params = new URLSearchParams({
      locationId: state.selectedLocationId,
      date: state.selectedDate,
      time: state.selectedTime,
      durationHours: String(state.selectedDuration),
      status: state.statusFilter
    });

    const data = await apiRequest(`/api/slots?${params.toString()}`);
    state.slots = data.slots || [];
    state.stats = data.stats || { total: 0, available: 0, booked: 0 };

    const badge = document.getElementById('activeWindowBadge');
    if (badge && data.window) {
      badge.textContent = `${data.window.date} • ${formatTime12Hr(data.window.time)} (${data.window.durationHours}h)`;
    }

    renderSlotsGrid();
  }

  function renderSlotsGrid() {
    document.getElementById('statTotalSlots').textContent = state.stats.total ?? 0;
    document.getElementById('statAvailableSlots').textContent = state.stats.available ?? 0;
    document.getElementById('statBookedSlots').textContent = state.stats.booked ?? 0;

    const grid = document.getElementById('slotsGrid');
    if (!grid) return;

    const visible = state.slots.filter(s => {
      if (state.typeFilter !== 'all' && s.type !== state.typeFilter) return false;
      return true;
    });

    if (visible.length === 0) {
      grid.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">🅿️</div>
          <h3>No Parking Slots Found</h3>
          <p>Try selecting another location, time window, or vehicle type filter.</p>
        </div>
      `;
      return;
    }

    grid.innerHTML = visible.map(slot => {
      const isAvail = slot.effectiveStatus === 'available';
      const isMaint = slot.effectiveStatus === 'maintenance';
      const cardClass = isAvail ? 'is-available' : 'is-booked';

      let badgeHtml = '';
      if (isAvail) badgeHtml = `<span class="slot-status-indicator badge-available">🟢 Available</span>`;
      else if (isMaint) badgeHtml = `<span class="slot-status-indicator badge-maintenance">🛠️ Maintenance</span>`;
      else badgeHtml = `<span class="slot-status-indicator badge-booked">🔴 Booked</span>`;

      let typeIcon = '🚗';
      if (slot.type === 'EV') typeIcon = '⚡';
      else if (slot.type === 'SUV') typeIcon = '🚙';
      else if (slot.type === 'Bike') typeIcon = '🏍️';

      let metaRows = '';
      if (isAvail) {
        metaRows = `
          <div class="meta-row">
            <span class="meta-label">Hourly Rate:</span>
            <span class="meta-val">${formatMoney(slot.hourlyRate)}/hr</span>
          </div>
          <div class="meta-row">
            <span class="meta-label">Est. (${state.selectedDuration}h):</span>
            <span class="meta-val text-green">${formatMoney(slot.estimatedTotalFee)}</span>
          </div>
        `;
      } else if (isMaint) {
        metaRows = `
          <div class="meta-row">
            <span class="meta-label">Condition:</span>
            <span class="meta-val">Temporarily Closed</span>
          </div>
          <div class="meta-row">
            <span class="meta-label">Hourly Rate:</span>
            <span class="meta-val">${formatMoney(slot.hourlyRate)}/hr</span>
          </div>
        `;
      } else {
        const win = slot.reservedWindow;
        const winStr = win ? `${win.date} • ${formatTime12Hr(win.time)} (${win.durationHours}h)` : 'Reserved in window';
        const vehStr = win ? win.vehicleTag : 'Occupied';
        metaRows = `
          <div class="meta-row">
            <span class="meta-label">Conflict:</span>
            <span class="meta-val">${escapeHtml(winStr)}</span>
          </div>
          <div class="meta-row">
            <span class="meta-label">Vehicle:</span>
            <span class="meta-val">${escapeHtml(vehStr)}</span>
          </div>
        `;
      }

      const actionBtn = isAvail
        ? `<button type="button" class="slot-action-btn btn-reserve" data-action="book-slot" data-slot-id="${escapeHtml(slot.id)}">
             <span>⚡</span> Reserve • ${formatMoney(slot.estimatedTotalFee)}
           </button>`
        : `<button type="button" class="slot-action-btn btn-booked-disabled" disabled>
             <span>🔒</span> ${isMaint ? 'Under Maintenance' : 'Booked for Selected Time'}
           </button>`;

      return `
        <div class="slot-card ${cardClass}" data-slot-id="${escapeHtml(slot.id)}">
          <div class="slot-top-bar"></div>
          <div class="slot-card-header">
            <div>
              <h3 class="slot-name">${escapeHtml(slot.name)}</h3>
              <span class="slot-location-tag">📍 ${escapeHtml(slot.locationName)}</span>
              <div class="slot-badges-row">
                <span class="slot-type-badge">${typeIcon} ${escapeHtml(slot.type)}</span>
                <span class="slot-rate-badge">${formatMoney(slot.hourlyRate)}/hr</span>
              </div>
            </div>
            ${badgeHtml}
          </div>
          <div class="slot-body">
            <div class="slot-meta">${metaRows}</div>
          </div>
          <div class="slot-card-footer">${actionBtn}</div>
        </div>
      `;
    }).join('');
  }

  /* ========================================================================
     BOOKING MODAL & FEE CALCULATION
     ======================================================================== */

  function openBookingModal(slotId) {
    const slot = state.slots.find(s => s.id === slotId);
    if (!slot) {
      showToast('Selected slot could not be found.', 'error');
      return;
    }
    if (slot.effectiveStatus !== 'available') {
      showToast('This slot is not available for the selected time window.', 'error');
      return;
    }

    document.getElementById('bookingSlotId').value = slot.id;
    document.getElementById('bookingHourlyRate').value = String(slot.hourlyRate);
    document.getElementById('modalSlotTitle').textContent = `Reserve ${slot.name}`;
    document.getElementById('bannerLocationName').textContent = slot.locationName;
    document.getElementById('bannerSlotName').textContent = slot.name;
    document.getElementById('bannerSlotType').textContent = `${slot.type} • ${formatMoney(slot.hourlyRate)}/hr`;

    const today = getLocalDateString(0);
    const nowTime = getCurrentTimeHHMM();
    const dateInput = document.getElementById('bookDate');
    dateInput.min = today;
    dateInput.value = state.selectedDate >= today ? state.selectedDate : today;

    let initialTime = state.selectedTime || nowTime;
    if (dateInput.value === today && initialTime < nowTime) {
      initialTime = nowTime;
    }
    document.getElementById('bookTime').value = initialTime;
    document.getElementById('bookDuration').value = String(state.selectedDuration || 2);

    // Pre-fill from logged-in user if available
    document.getElementById('bookName').value = state.user ? state.user.name : '';
    document.getElementById('bookPhone').value = state.user ? state.user.phone : '';
    document.getElementById('bookVehicle').value = (state.user && state.user.defaultVehicle) ? state.user.defaultVehicle : '';

    updateFeePreview();

    const modal = document.getElementById('bookingModal');
    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');
    setTimeout(() => document.getElementById('bookName')?.focus(), 100);
  }

  function updateFeePreview() {
    const rate = parseFloat(document.getElementById('bookingHourlyRate').value || '50');
    const dur = parseInt(document.getElementById('bookDuration').value || '2', 10);
    const total = rate * dur;

    document.getElementById('feeHourlyDisplay').textContent = `${formatMoney(rate)} / hr`;
    document.getElementById('feeDurationDisplay').textContent = `${dur} ${dur === 1 ? 'Hour' : 'Hours'}`;
    document.getElementById('feeTotalDisplay').textContent = formatMoney(total);
  }

  function closeBookingModal() {
    const modal = document.getElementById('bookingModal');
    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');
  }

  async function handleBookingSubmit(event) {
    event.preventDefault();

    const slotId = document.getElementById('bookingSlotId').value;
    const date = document.getElementById('bookDate').value;
    const time = document.getElementById('bookTime').value;
    const durationHours = parseInt(document.getElementById('bookDuration').value, 10);
    const name = document.getElementById('bookName').value.trim();
    const phone = document.getElementById('bookPhone').value.trim();
    const vehicleNumber = document.getElementById('bookVehicle').value.trim().toUpperCase();

    const dtError = validateLocalDateTimeNotPast(date, time);
    if (dtError) {
      showToast(dtError, 'error');
      return;
    }
    if (name.length < 2) {
      showToast('Please enter a valid full name (at least 2 characters).', 'error');
      return;
    }
    if (!/^[0-9]{10,15}$/.test(phone.replace(/[\s()-]/g, ''))) {
      showToast('Please enter a valid 10 to 15 digit phone number.', 'error');
      return;
    }
    if (vehicleNumber.length < 4) {
      showToast('Please enter a valid vehicle number.', 'error');
      return;
    }

    const submitBtn = document.getElementById('confirmBookingBtn');
    submitBtn.disabled = true;
    const prevLabel = submitBtn.textContent;
    submitBtn.textContent = 'Reserving...';

    try {
      const res = await apiRequest('/api/bookings', {
        method: 'POST',
        body: { slotId, name, phone, vehicleNumber, date, time, durationHours }
      });

      closeBookingModal();
      state.selectedDate = date;
      state.selectedTime = time;
      state.selectedDuration = durationHours;
      document.getElementById('filterDate').value = date;
      document.getElementById('filterTime').value = time;
      document.getElementById('filterDuration').value = String(durationHours);

      await loadLocationsAndSlots();
      showToast(`Slot reserved! Booking ID: ${res.booking.bookingId}`, 'success');
      showBookingConfirmation(res.booking);
    } catch (err) {
      showToast(err.message, 'error');
      if (err.status === 409) {
        await loadSlotsForWindow();
      }
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = prevLabel;
    }
  }

  /* ========================================================================
     DIGITAL CONFIRMATION PASS & QR CODE
     ======================================================================== */

  function showBookingConfirmation(booking) {
    const isCancelled = booking.status === 'cancelled';

    const header = document.getElementById('ticketModalHeader');
    const icon = document.getElementById('ticketStatusIcon');
    const title = document.getElementById('ticketModalTitle');
    const sub = document.getElementById('ticketModalSubtitle');
    const badge = document.getElementById('ticketStatusBadge');

    if (isCancelled) {
      header.classList.remove('header-success');
      icon.textContent = '✕';
      icon.style.backgroundColor = 'var(--red-main)';
      title.textContent = 'Cancelled Reservation';
      sub.textContent = 'This booking was cancelled and preserved in history.';
      badge.textContent = 'CANCELLED';
      badge.style.backgroundColor = 'var(--red-main)';
    } else {
      header.classList.add('header-success');
      icon.textContent = '✓';
      icon.style.backgroundColor = 'var(--green-main)';
      title.textContent = 'Booking Confirmed!';
      sub.textContent = 'Your parking slot is officially reserved.';
      badge.textContent = 'CONFIRMED';
      badge.style.backgroundColor = 'var(--green-main)';
    }

    document.getElementById('ticketBookingId').textContent = booking.bookingId;
    document.getElementById('ticketLocationName').textContent = booking.locationName || 'ParkEase Hub';
    document.getElementById('ticketSlotName').textContent = booking.slotName;
    document.getElementById('ticketVehicleType').textContent = booking.vehicleType || 'Car';
    document.getElementById('ticketDate').textContent = booking.date;
    document.getElementById('ticketTime').textContent = `${formatTime12Hr(booking.time)} (${booking.durationHours}h)`;
    document.getElementById('ticketCustomerName').textContent = booking.customerName;
    document.getElementById('ticketTotalFee').textContent = formatMoney(booking.totalFee);
    document.getElementById('ticketCustomerPhone').textContent = booking.phone;
    document.getElementById('ticketVehicleNumber').textContent = booking.vehicleNumber;

    const qrBox = document.getElementById('ticketQrContainer');
    if (qrBox && window.ParkEaseQR) {
      const qrText = booking.qrPayload || `PARKEASE|ID:${booking.bookingId}|SLOT:${booking.slotName}|DATE:${booking.date}|TIME:${booking.time}`;
      qrBox.innerHTML = window.ParkEaseQR.generateSvg(qrText, 128);
    }

    const modal = document.getElementById('confirmationModal');
    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');
  }

  function closeConfirmationModal() {
    const modal = document.getElementById('confirmationModal');
    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');
  }

  function copyBookingId() {
    const id = document.getElementById('ticketBookingId').textContent;
    if (navigator.clipboard) {
      navigator.clipboard.writeText(id)
        .then(() => showToast('Booking ID copied to clipboard!', 'info'))
        .catch(() => showToast(`Booking ID: ${id}`, 'info'));
    } else {
      showToast(`Booking ID: ${id}`, 'info');
    }
  }

  /* ========================================================================
     FIND BOOKING (LOOKUP VIEW)
     ======================================================================== */

  async function handleBookingLookup(event) {
    event.preventDefault();
    const query = document.getElementById('lookupQuery').value.trim();
    const container = document.getElementById('lookupResult');
    if (!query || !container) return;

    try {
      const res = await apiRequest(`/api/bookings/lookup?q=${encodeURIComponent(query)}`);
      state.lookupResults = res.bookings || [];
      renderLookupResults();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function renderLookupResults() {
    const container = document.getElementById('lookupResult');
    if (!container) return;

    if (state.lookupResults.length === 0) {
      container.innerHTML = `
        <div class="empty-state" style="padding: 2rem 1rem;">
          <div class="empty-icon">❌</div>
          <h3>No Reservations Found</h3>
          <p>No active or historical booking matched your search. Check your Booking ID or vehicle number.</p>
        </div>
      `;
      return;
    }

    container.innerHTML = state.lookupResults.map(b => {
      const isCancelled = b.status === 'cancelled';
      return `
        <div class="parking-ticket" style="margin-top: 1rem;">
          <div class="ticket-header">
            <div class="ticket-brand">🅿️ ${escapeHtml(b.locationName)}</div>
            <div class="ticket-badge" style="background-color: ${isCancelled ? '#64748b' : 'var(--green-main)'};">
              ${isCancelled ? 'CANCELLED' : 'CONFIRMED'}
            </div>
          </div>
          <div class="ticket-details-grid">
            <div class="ticket-detail-item">
              <span class="ticket-label">BOOKING ID</span>
              <span class="ticket-val"><code>${escapeHtml(b.bookingId)}</code></span>
            </div>
            <div class="ticket-detail-item">
              <span class="ticket-label">SLOT &amp; TYPE</span>
              <span class="ticket-val highlight">${escapeHtml(b.slotName)} (${escapeHtml(b.vehicleType)})</span>
            </div>
            <div class="ticket-detail-item">
              <span class="ticket-label">DATE &amp; TIME</span>
              <span class="ticket-val">${escapeHtml(b.date)} • ${formatTime12Hr(b.time)} (${b.durationHours}h)</span>
            </div>
            <div class="ticket-detail-item">
              <span class="ticket-label">TOTAL FEE</span>
              <span class="ticket-val text-green">${formatMoney(b.totalFee)}</span>
            </div>
            <div class="ticket-detail-item">
              <span class="ticket-label">CUSTOMER</span>
              <span class="ticket-val">${escapeHtml(b.customerName)} (${escapeHtml(b.phone)})</span>
            </div>
            <div class="ticket-detail-item">
              <span class="ticket-label">VEHICLE</span>
              <span class="ticket-val vehicle-plate">${escapeHtml(b.vehicleNumber)}</span>
            </div>
          </div>
          <div class="modal-footer flex-between" style="border:none; padding-top:0.5rem; margin-top:0.5rem;">
            <button type="button" class="btn btn-outline btn-sm" data-action="view-lookup-ticket" data-booking-id="${escapeHtml(b.bookingId)}">
              🎫 View QR Ticket
            </button>
            ${!isCancelled ? `
              <button type="button" class="btn btn-outline-danger btn-sm" data-action="cancel-lookup-booking" data-booking-id="${escapeHtml(b.bookingId)}">
                Cancel Reservation
              </button>` : '<span class="help-text">Cancelled &amp; preserved in history</span>'}
          </div>
        </div>
      `;
    }).join('');
  }

  async function cancelBookingInteractive(bookingId, isOwnerOrAdmin) {
    let verifyPhone = null;
    if (!isOwnerOrAdmin) {
      verifyPhone = window.prompt(`To cancel booking ${bookingId}, please confirm the registered phone number:`);
      if (verifyPhone === null) return false;
    } else {
      if (!window.confirm(`Cancel reservation ${bookingId}? The slot will be released while keeping the record in history.`)) {
        return false;
      }
    }

    try {
      await apiRequest(`/api/bookings/${encodeURIComponent(bookingId)}/cancel`, {
        method: 'POST',
        body: verifyPhone ? { phone: verifyPhone } : {}
      });
      showToast(`Booking ${bookingId} cancelled. History preserved.`, 'info');
      return true;
    } catch (err) {
      showToast(err.message, 'error');
      return false;
    }
  }

  /* ========================================================================
     USER REGISTRATION, LOGIN & DASHBOARD
     ======================================================================== */

  async function renderUserView() {
    const guestPanel = document.getElementById('userGuestPanel');
    const dashPanel = document.getElementById('userDashboardPanel');
    if (!guestPanel || !dashPanel) return;

    if (!state.user) {
      guestPanel.classList.remove('hidden');
      dashPanel.classList.add('hidden');
      return;
    }

    guestPanel.classList.add('hidden');
    dashPanel.classList.remove('hidden');

    document.getElementById('dashUserName').textContent = state.user.name;
    document.getElementById('dashUserEmail').textContent = state.user.email;
    document.getElementById('profileNameInput').value = state.user.name;
    document.getElementById('profilePhoneInput').value = state.user.phone || '';
    document.getElementById('profileVehicleInput').value = state.user.defaultVehicle || '';

    try {
      const res = await apiRequest('/api/bookings/my');
      state.userBookings = res.bookings || [];
      renderUserBookings();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function renderUserBookings() {
    const all = state.userBookings;
    const confirmed = all.filter(b => b.status === 'confirmed');
    const cancelled = all.filter(b => b.status === 'cancelled');
    const spent = confirmed.reduce((sum, b) => sum + Number(b.totalFee || 0), 0);

    document.getElementById('userStatTotal').textContent = all.length;
    document.getElementById('userStatConfirmed').textContent = confirmed.length;
    document.getElementById('userStatCancelled').textContent = cancelled.length;
    document.getElementById('userStatSpent').textContent = formatMoney(spent);

    const listEl = document.getElementById('userBookingsList');
    if (!listEl) return;

    const filtered = all.filter(b => {
      if (state.userHistoryFilter === 'all') return true;
      return b.status === state.userHistoryFilter;
    });

    if (filtered.length === 0) {
      listEl.innerHTML = `
        <div class="empty-state" style="padding: 2rem 1rem;">
          <div class="empty-icon">🎫</div>
          <h3>No Bookings Here</h3>
          <p>Reserve a parking spot from the Parking Slots tab to see it in your history.</p>
        </div>
      `;
      return;
    }

    listEl.innerHTML = filtered.map(b => {
      const isCancelled = b.status === 'cancelled';
      const statusBadge = isCancelled
        ? `<span class="slot-status-indicator badge-cancelled">Cancelled</span>`
        : `<span class="slot-status-indicator badge-available">Confirmed</span>`;

      return `
        <div class="booking-history-item ${isCancelled ? 'is-cancelled' : ''}">
          <div class="booking-history-main">
            <div class="booking-history-top">
              <strong>${escapeHtml(b.locationName)} — ${escapeHtml(b.slotName)}</strong>
              <code>${escapeHtml(b.bookingId)}</code>
              ${statusBadge}
            </div>
            <div class="booking-history-meta">
              📅 ${escapeHtml(b.date)} at ${formatTime12Hr(b.time)} (${b.durationHours}h) • 🚘 ${escapeHtml(b.vehicleNumber)} • <strong>${formatMoney(b.totalFee)}</strong>
            </div>
          </div>
          <div class="booking-history-actions">
            <button type="button" class="btn btn-outline btn-sm" data-action="view-user-ticket" data-booking-id="${escapeHtml(b.bookingId)}">
              🎫 Ticket &amp; QR
            </button>
            ${!isCancelled ? `
              <button type="button" class="btn btn-outline-danger btn-sm" data-action="cancel-user-booking" data-booking-id="${escapeHtml(b.bookingId)}">
                Cancel
              </button>` : ''}
          </div>
        </div>
      `;
    }).join('');
  }

  async function handleUserLogin(event) {
    event.preventDefault();
    const email = document.getElementById('loginEmail').value.trim();
    const password = document.getElementById('loginPassword').value;

    try {
      const res = await apiRequest('/api/auth/login', {
        method: 'POST',
        body: { email, password }
      });
      setAuthSession(res.token, res.user);
      showToast(`Welcome back, ${res.user.name}!`, 'success');
      renderUserView();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleUserRegister(event) {
    event.preventDefault();
    const name = document.getElementById('regName').value.trim();
    const email = document.getElementById('regEmail').value.trim();
    const phone = document.getElementById('regPhone').value.trim();
    const defaultVehicle = document.getElementById('regVehicle').value.trim().toUpperCase();
    const password = document.getElementById('regPassword').value;

    try {
      const res = await apiRequest('/api/auth/register', {
        method: 'POST',
        body: { name, email, phone, defaultVehicle, password }
      });
      setAuthSession(res.token, res.user);
      showToast('Account created and signed in!', 'success');
      document.getElementById('userRegisterForm').reset();
      renderUserView();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleProfileUpdate(event) {
    event.preventDefault();
    const name = document.getElementById('profileNameInput').value.trim();
    const phone = document.getElementById('profilePhoneInput').value.trim();
    const defaultVehicle = document.getElementById('profileVehicleInput').value.trim().toUpperCase();

    try {
      const res = await apiRequest('/api/auth/profile', {
        method: 'PUT',
        body: { name, phone, defaultVehicle }
      });
      state.user = res.user;
      renderHeaderAuth();
      document.getElementById('dashUserName').textContent = res.user.name;
      document.getElementById('editProfileCard').classList.add('hidden');
      showToast('Profile updated!', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  /* ========================================================================
     ADMIN DASHBOARD (SERVER-AUTHENTICATED)
     ======================================================================== */

  async function renderAdminView() {
    const lockOverlay = document.getElementById('adminLockOverlay');
    const panelContent = document.getElementById('adminPanelContent');
    if (!lockOverlay || !panelContent) return;

    if (!state.user || state.user.role !== 'admin') {
      lockOverlay.classList.remove('hidden');
      panelContent.classList.add('hidden');
      return;
    }

    lockOverlay.classList.add('hidden');
    panelContent.classList.remove('hidden');
    await fetchAndRenderAdminDashboard();
  }

  async function fetchAndRenderAdminDashboard() {
    try {
      const data = await apiRequest('/api/admin/dashboard');
      state.adminData = data;
      state.locations = data.locations || state.locations;
      populateLocationSelects();
      renderAdminDashboardContents();
    } catch (err) {
      showToast(err.message, 'error');
      if (err.status === 401 || err.status === 403) {
        renderAdminView();
      }
    }
  }

  function renderAdminDashboardContents() {
    if (!state.adminData) return;
    const { analytics, slots, bookings } = state.adminData;

    document.getElementById('adminStatInventory').textContent = `${analytics.totalLocations} / ${analytics.totalSlots}`;
    document.getElementById('adminStatConfirmed').textContent = analytics.confirmedBookings;
    document.getElementById('adminStatCancelled').textContent = analytics.cancelledBookings;
    document.getElementById('adminStatRevenue').textContent = formatMoney(analytics.totalRevenue);

    // Slots table
    const filteredSlots = slots.filter(s =>
      state.adminSlotLocationFilter === 'all' || s.locationId === state.adminSlotLocationFilter
    );
    document.getElementById('adminSlotCount').textContent = filteredSlots.length;

    const slotsBody = document.getElementById('adminSlotsTableBody');
    if (slotsBody) {
      if (filteredSlots.length === 0) {
        slotsBody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:var(--text-muted);">No slots found.</td></tr>`;
      } else {
        slotsBody.innerHTML = filteredSlots.map(s => {
          const isAvail = s.status === 'available';
          const statusBadge = isAvail
            ? `<span class="slot-status-indicator badge-available">🟢 Available</span>`
            : `<span class="slot-status-indicator badge-maintenance">🛠️ Maintenance</span>`;
          const nextStatus = isAvail ? 'maintenance' : 'available';
          const toggleText = isAvail ? 'Set Maintenance' : 'Set Available';

          return `
            <tr>
              <td>${escapeHtml(s.locationName)}</td>
              <td><strong>${escapeHtml(s.name)}</strong></td>
              <td><span class="slot-type-badge">${escapeHtml(s.type)}</span></td>
              <td>${formatMoney(s.hourlyRate)}/hr</td>
              <td>${statusBadge}</td>
              <td>${s.activeBookingId ? `<code>${escapeHtml(s.activeBookingId)}</code>` : '<span style="color:var(--text-light);">Free now</span>'}</td>
              <td>
                <div class="table-actions">
                  <button type="button" class="btn btn-outline btn-sm" data-action="admin-toggle-slot" data-slot-id="${escapeHtml(s.id)}" data-next-status="${nextStatus}">
                    ${toggleText}
                  </button>
                  <button type="button" class="btn btn-outline-danger btn-sm" data-action="admin-delete-slot" data-slot-id="${escapeHtml(s.id)}" data-slot-name="${escapeHtml(s.name)}">
                    🗑️ Delete
                  </button>
                </div>
              </td>
            </tr>
          `;
        }).join('');
      }
    }

    // Bookings history table
    const filteredBookings = bookings.filter(b =>
      state.adminBookingFilter === 'all' || b.status === state.adminBookingFilter
    );
    document.getElementById('adminBookingsCount').textContent = filteredBookings.length;

    const bookingsBody = document.getElementById('adminBookingsTableBody');
    if (bookingsBody) {
      if (filteredBookings.length === 0) {
        bookingsBody.innerHTML = `<tr><td colspan="8" style="text-align:center;color:var(--text-muted);">No booking records match this filter.</td></tr>`;
      } else {
        bookingsBody.innerHTML = filteredBookings.map(b => {
          const isCancelled = b.status === 'cancelled';
          const statusBadge = isCancelled
            ? `<span class="slot-status-indicator badge-cancelled">Cancelled</span>`
            : `<span class="slot-status-indicator badge-available">Confirmed</span>`;
          return `
            <tr>
              <td><code>${escapeHtml(b.bookingId)}</code></td>
              <td><strong>${escapeHtml(b.slotName)}</strong><br><small style="color:var(--text-muted);">${escapeHtml(b.locationName)}</small></td>
              <td>${escapeHtml(b.customerName)}<br><small style="color:var(--text-muted);">${escapeHtml(b.phone)}</small></td>
              <td><span class="vehicle-plate" style="font-size:0.8rem;padding:0.1rem 0.4rem;">${escapeHtml(b.vehicleNumber)}</span></td>
              <td>${escapeHtml(b.date)}<br><small>${formatTime12Hr(b.time)} (${b.durationHours}h)</small></td>
              <td><strong>${formatMoney(b.totalFee)}</strong></td>
              <td>${statusBadge}</td>
              <td>
                <div class="table-actions">
                  <button type="button" class="btn btn-outline btn-sm" data-action="admin-view-ticket" data-booking-id="${escapeHtml(b.bookingId)}">QR</button>
                  ${!isCancelled ? `
                    <button type="button" class="btn btn-outline-danger btn-sm" data-action="admin-cancel-booking" data-booking-id="${escapeHtml(b.bookingId)}">
                      Cancel
                    </button>` : ''}
                </div>
              </td>
            </tr>
          `;
        }).join('');
      }
    }
  }

  async function handleAdminLogin(event) {
    event.preventDefault();
    const email = document.getElementById('adminEmailInput').value.trim();
    const password = document.getElementById('adminPasswordInput').value;

    try {
      const res = await apiRequest('/api/admin/login', {
        method: 'POST',
        body: { email, password }
      });
      setAuthSession(res.token, res.user);
      document.getElementById('adminPasswordInput').value = '';
      showToast('Administrator authenticated!', 'success');
      renderAdminView();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleAddLocation(event) {
    event.preventDefault();
    const name = document.getElementById('newLocName').value.trim();
    const city = document.getElementById('newLocCity').value.trim();
    const address = document.getElementById('newLocAddress').value.trim();
    const baseRate = parseFloat(document.getElementById('newLocRate').value);

    try {
      await apiRequest('/api/admin/locations', {
        method: 'POST',
        body: { name, city, address, baseRate, openHours: '24/7' }
      });
      document.getElementById('addLocationForm').reset();
      document.getElementById('newLocRate').value = '50';
      showToast(`Added location "${name}"!`, 'success');
      await fetchAndRenderAdminDashboard();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function handleAddSlot(event) {
    event.preventDefault();
    const locationId = document.getElementById('newSlotLocation').value;
    const name = document.getElementById('newSlotName').value.trim();
    const type = document.getElementById('newSlotType').value;
    const status = document.getElementById('newSlotStatus').value;

    try {
      await apiRequest('/api/admin/slots', {
        method: 'POST',
        body: { locationId, name, type, status }
      });
      document.getElementById('newSlotName').value = '';
      showToast(`Added ${name}!`, 'success');
      await fetchAndRenderAdminDashboard();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  /* ========================================================================
     EVENT BINDINGS & DELEGATION
     ======================================================================== */

  function bindEvents() {
    // Brand & Nav Tabs
    document.getElementById('brandLogo')?.addEventListener('click', () => switchView('slotsView'));
    document.getElementById('footerAdminBtn')?.addEventListener('click', () => switchView('adminView'));
    document.querySelectorAll('.nav-btn').forEach(btn => {
      btn.addEventListener('click', () => switchView(btn.dataset.view));
    });

    document.getElementById('retryConnectionBtn')?.addEventListener('click', () => {
      loadLocationsAndSlots();
    });

    // Location Cards Delegation
    document.getElementById('locationsStrip')?.addEventListener('click', (e) => {
      const card = e.target.closest('.location-card');
      if (!card) return;
      state.selectedLocationId = card.dataset.locationId || 'all';
      const locSelect = document.getElementById('filterLocation');
      if (locSelect) locSelect.value = state.selectedLocationId;
      renderLocationsStrip();
      loadSlotsForWindow().catch(err => showToast(err.message, 'error'));
    });

    // Availability Filter Form
    const availForm = document.getElementById('availabilityFilterForm');
    availForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      state.selectedLocationId = document.getElementById('filterLocation').value;
      state.selectedDate = document.getElementById('filterDate').value;
      state.selectedTime = document.getElementById('filterTime').value;
      state.selectedDuration = parseInt(document.getElementById('filterDuration').value, 10);

      const err = validateLocalDateTimeNotPast(state.selectedDate, state.selectedTime);
      if (err) {
        showToast(err, 'error');
        return;
      }
      renderLocationsStrip();
      try {
        await loadSlotsForWindow();
      } catch (apiErr) {
        showToast(apiErr.message, 'error');
      }
    });

    // Status & Type Filter Pills
    document.getElementById('statusFilterGroup')?.addEventListener('click', (e) => {
      const btn = e.target.closest('.pill-btn');
      if (!btn) return;
      document.querySelectorAll('#statusFilterGroup .pill-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.statusFilter = btn.dataset.status;
      loadSlotsForWindow().catch(err => showToast(err.message, 'error'));
    });

    document.getElementById('typeFilterGroup')?.addEventListener('click', (e) => {
      const btn = e.target.closest('.pill-btn');
      if (!btn) return;
      document.querySelectorAll('#typeFilterGroup .pill-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.typeFilter = btn.dataset.type;
      renderSlotsGrid();
    });

    // Slots Grid Delegation
    document.getElementById('slotsGrid')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action="book-slot"]');
      if (!btn) return;
      openBookingModal(btn.dataset.slotId);
    });

    // Booking Modal Controls
    document.getElementById('bookDuration')?.addEventListener('change', updateFeePreview);
    document.getElementById('bookingForm')?.addEventListener('submit', handleBookingSubmit);
    document.getElementById('closeBookingModalBtn')?.addEventListener('click', closeBookingModal);
    document.getElementById('cancelBookingModalBtn')?.addEventListener('click', closeBookingModal);

    // Confirmation Modal Controls
    document.getElementById('closeConfirmationModalBtn')?.addEventListener('click', closeConfirmationModal);
    document.getElementById('doneTicketBtn')?.addEventListener('click', closeConfirmationModal);
    document.getElementById('copyBookingIdBtn')?.addEventListener('click', copyBookingId);
    document.getElementById('printTicketBtn')?.addEventListener('click', () => window.print());

    // Lookup Form & Results Delegation
    document.getElementById('lookupForm')?.addEventListener('submit', handleBookingLookup);
    document.getElementById('lookupResult')?.addEventListener('click', async (e) => {
      const viewBtn = e.target.closest('[data-action="view-lookup-ticket"]');
      if (viewBtn) {
        const b = state.lookupResults.find(x => x.bookingId === viewBtn.dataset.bookingId);
        if (b) showBookingConfirmation(b);
        return;
      }
      const cancelBtn = e.target.closest('[data-action="cancel-lookup-booking"]');
      if (cancelBtn) {
        const b = state.lookupResults.find(x => x.bookingId === cancelBtn.dataset.bookingId);
        const isOwnerOrAdmin = state.user && (state.user.role === 'admin' || (b && b.userId === state.user.id));
        const ok = await cancelBookingInteractive(cancelBtn.dataset.bookingId, isOwnerOrAdmin);
        if (ok) {
          document.getElementById('lookupForm').dispatchEvent(new Event('submit'));
          loadLocationsAndSlots();
        }
      }
    });

    // User Auth & Dashboard Controls
    document.getElementById('showLoginTabBtn')?.addEventListener('click', () => {
      document.getElementById('showLoginTabBtn').classList.add('active');
      document.getElementById('showRegisterTabBtn').classList.remove('active');
      document.getElementById('userLoginForm').classList.remove('hidden');
      document.getElementById('userRegisterForm').classList.add('hidden');
    });
    document.getElementById('showRegisterTabBtn')?.addEventListener('click', () => {
      document.getElementById('showRegisterTabBtn').classList.add('active');
      document.getElementById('showLoginTabBtn').classList.remove('active');
      document.getElementById('userRegisterForm').classList.remove('hidden');
      document.getElementById('userLoginForm').classList.add('hidden');
    });

    document.getElementById('userLoginForm')?.addEventListener('submit', handleUserLogin);
    document.getElementById('userRegisterForm')?.addEventListener('submit', handleUserRegister);
    document.getElementById('userLogoutBtn')?.addEventListener('click', handleSignOut);
    document.getElementById('toggleEditProfileBtn')?.addEventListener('click', () => {
      document.getElementById('editProfileCard')?.classList.toggle('hidden');
    });
    document.getElementById('editProfileForm')?.addEventListener('submit', handleProfileUpdate);

    document.getElementById('userHistoryFilterGroup')?.addEventListener('click', (e) => {
      const btn = e.target.closest('.pill-btn');
      if (!btn) return;
      document.querySelectorAll('#userHistoryFilterGroup .pill-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.userHistoryFilter = btn.dataset.historyStatus;
      renderUserBookings();
    });

    document.getElementById('userBookingsList')?.addEventListener('click', async (e) => {
      const viewBtn = e.target.closest('[data-action="view-user-ticket"]');
      if (viewBtn) {
        const b = state.userBookings.find(x => x.bookingId === viewBtn.dataset.bookingId);
        if (b) showBookingConfirmation(b);
        return;
      }
      const cancelBtn = e.target.closest('[data-action="cancel-user-booking"]');
      if (cancelBtn) {
        const ok = await cancelBookingInteractive(cancelBtn.dataset.bookingId, true);
        if (ok) {
          await renderUserView();
          loadLocationsAndSlots();
        }
      }
    });

    // Admin Forms & Table Delegation
    document.getElementById('adminLoginForm')?.addEventListener('submit', handleAdminLogin);
    document.getElementById('lockAdminBtn')?.addEventListener('click', handleSignOut);
    document.getElementById('refreshAdminBtn')?.addEventListener('click', fetchAndRenderAdminDashboard);
    document.getElementById('addLocationForm')?.addEventListener('submit', handleAddLocation);
    document.getElementById('addSlotForm')?.addEventListener('submit', handleAddSlot);

    document.getElementById('adminSlotLocationFilter')?.addEventListener('change', (e) => {
      state.adminSlotLocationFilter = e.target.value;
      renderAdminDashboardContents();
    });

    document.getElementById('adminBookingFilterGroup')?.addEventListener('click', (e) => {
      const btn = e.target.closest('.pill-btn');
      if (!btn) return;
      document.querySelectorAll('#adminBookingFilterGroup .pill-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.adminBookingFilter = btn.dataset.adminBookingStatus;
      renderAdminDashboardContents();
    });

    document.getElementById('adminSlotsTableBody')?.addEventListener('click', async (e) => {
      const toggleBtn = e.target.closest('[data-action="admin-toggle-slot"]');
      if (toggleBtn) {
        const slotId = toggleBtn.dataset.slotId;
        const status = toggleBtn.dataset.nextStatus;
        try {
          await apiRequest(`/api/admin/slots/${encodeURIComponent(slotId)}`, {
            method: 'PATCH',
            body: { status }
          });
          showToast(`Slot status updated to ${status}.`, 'success');
          await fetchAndRenderAdminDashboard();
        } catch (err) {
          showToast(err.message, 'error');
        }
        return;
      }

      const delBtn = e.target.closest('[data-action="admin-delete-slot"]');
      if (delBtn) {
        const slotId = delBtn.dataset.slotId;
        const slotName = delBtn.dataset.slotName;
        if (!window.confirm(`Delete ${slotName}? This cannot be undone.`)) return;
        try {
          await apiRequest(`/api/admin/slots/${encodeURIComponent(slotId)}`, { method: 'DELETE' });
          showToast(`Deleted ${slotName}.`, 'info');
          await fetchAndRenderAdminDashboard();
        } catch (err) {
          showToast(err.message, 'error');
        }
      }
    });

    document.getElementById('adminBookingsTableBody')?.addEventListener('click', async (e) => {
      const viewBtn = e.target.closest('[data-action="admin-view-ticket"]');
      if (viewBtn && state.adminData) {
        const b = state.adminData.bookings.find(x => x.bookingId === viewBtn.dataset.bookingId);
        if (b) showBookingConfirmation(b);
        return;
      }
      const cancelBtn = e.target.closest('[data-action="admin-cancel-booking"]');
      if (cancelBtn) {
        const bookingId = cancelBtn.dataset.bookingId;
        if (!window.confirm(`Cancel reservation ${bookingId}? The record will be preserved as cancelled.`)) return;
        try {
          await apiRequest(`/api/admin/bookings/${encodeURIComponent(bookingId)}/cancel`, { method: 'POST' });
          showToast(`Booking ${bookingId} cancelled.`, 'success');
          await fetchAndRenderAdminDashboard();
        } catch (err) {
          showToast(err.message, 'error');
        }
      }
    });

    // Backdrop & Escape modal closing
    window.addEventListener('click', (e) => {
      if (e.target.classList.contains('modal-backdrop')) {
        closeBookingModal();
        closeConfirmationModal();
      }
    });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeBookingModal();
        closeConfirmationModal();
      }
    });
  }

  /* ========================================================================
     INITIALIZATION
     ======================================================================== */

  document.addEventListener('DOMContentLoaded', async () => {
    const today = getLocalDateString(0);
    const filterDate = document.getElementById('filterDate');
    if (filterDate) {
      filterDate.min = today;
      filterDate.value = state.selectedDate;
    }
    const filterTime = document.getElementById('filterTime');
    if (filterTime) {
      filterTime.value = state.selectedTime;
    }

    bindEvents();
    await restoreSession();

    const hash = window.location.hash.toLowerCase();
    if (hash === '#admin' || hash === '#adminview') {
      switchView('adminView');
    } else if (hash === '#lookup' || hash === '#lookupview') {
      switchView('lookupView');
    } else if (hash === '#dashboard' || hash === '#user' || hash === '#userview') {
      switchView('userView');
    } else {
      await loadLocationsAndSlots();
    }
  });
})();
