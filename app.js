/**
 * ParkEase - Smart Parking Slot Reservation System
 * Pure Vanilla JavaScript with localStorage persistence
 */

// Storage Keys
const STORAGE_KEY_SLOTS = 'parkease_slots_data';
const STORAGE_KEY_BOOKINGS = 'parkease_bookings_data';
const ADMIN_PIN = '1234';

// Default Seed Slots
const DEFAULT_SLOTS = [
  { id: 'slot-1', name: 'Slot 1', type: 'Car', status: 'available', bookingId: null },
  { id: 'slot-2', name: 'Slot 2', type: 'Car', status: 'available', bookingId: null },
  { id: 'slot-3', name: 'Slot 3', type: 'EV', status: 'available', bookingId: null },
  { id: 'slot-4', name: 'Slot 4', type: 'Car', status: 'booked', bookingId: 'PRK-84920' },
  { id: 'slot-5', name: 'Slot 5', type: 'SUV', status: 'available', bookingId: null },
  { id: 'slot-6', name: 'Slot 6', type: 'Bike', status: 'available', bookingId: null },
  { id: 'slot-7', name: 'Slot 7', type: 'Car', status: 'available', bookingId: null },
  { id: 'slot-8', name: 'Slot 8', type: 'EV', status: 'booked', bookingId: 'PRK-61024' },
  { id: 'slot-9', name: 'Slot 9', type: 'Car', status: 'available', bookingId: null },
  { id: 'slot-10', name: 'Slot 10', type: 'SUV', status: 'available', bookingId: null }
];

// Default Seed Bookings
const DEFAULT_BOOKINGS = [
  {
    bookingId: 'PRK-84920',
    slotId: 'slot-4',
    slotName: 'Slot 4',
    vehicleType: 'Car',
    name: 'David Miller',
    phone: '9876543210',
    vehicleNumber: 'MH-02-CD-5678',
    date: getFutureDate(0),
    time: '14:30',
    duration: '2 Hours',
    timestamp: Date.now() - 3600000
  },
  {
    bookingId: 'PRK-61024',
    slotId: 'slot-8',
    slotName: 'Slot 8',
    vehicleType: 'EV',
    name: 'Sarah Connor',
    phone: '9123456789',
    vehicleNumber: 'DL-01-EV-9999',
    date: getFutureDate(1),
    time: '11:00',
    duration: '4 Hours',
    timestamp: Date.now() - 7200000
  }
];

// Active Filter State
let currentFilter = 'all';

// Helper function for default dates (YYYY-MM-DD)
function getFutureDate(daysAhead = 0) {
  const date = new Date();
  date.setDate(date.getDate() + daysAhead);
  return date.toISOString().split('T')[0];
}

// Helper function for current time (HH:MM)
function getCurrentTime() {
  const now = new Date();
  const hours = String(now.getHours()).padStart(2, '0');
  const minutes = String(now.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

// Format 24-hr time to 12-hr format (e.g. 14:30 -> 02:30 PM)
function formatTime12Hr(time24) {
  if (!time24) return '';
  const [hours, minutes] = time24.split(':');
  let h = parseInt(hours, 10);
  const ampm = h >= 12 ? 'PM' : 'AM';
  h = h % 12;
  h = h ? h : 12; // '0' should be '12'
  return `${String(h).padStart(2, '0')}:${minutes} ${ampm}`;
}

/* ==========================================================================
   STORAGE FUNCTIONS
   ========================================================================== */

function getSlots() {
  const stored = localStorage.getItem(STORAGE_KEY_SLOTS);
  if (!stored) {
    saveSlots(DEFAULT_SLOTS);
    return DEFAULT_SLOTS;
  }
  try {
    return JSON.parse(stored);
  } catch (e) {
    console.error('Error parsing slots data:', e);
    return DEFAULT_SLOTS;
  }
}

function saveSlots(slots) {
  localStorage.setItem(STORAGE_KEY_SLOTS, JSON.stringify(slots));
}

function getBookings() {
  const stored = localStorage.getItem(STORAGE_KEY_BOOKINGS);
  if (!stored) {
    saveBookings(DEFAULT_BOOKINGS);
    return DEFAULT_BOOKINGS;
  }
  try {
    return JSON.parse(stored);
  } catch (e) {
    console.error('Error parsing bookings data:', e);
    return DEFAULT_BOOKINGS;
  }
}

function saveBookings(bookings) {
  localStorage.setItem(STORAGE_KEY_BOOKINGS, JSON.stringify(bookings));
}

function resetDefaultSlots() {
  if (confirm('Are you sure you want to reset all parking slots and bookings to default demo data?')) {
    saveSlots(DEFAULT_SLOTS);
    saveBookings(DEFAULT_BOOKINGS);
    renderSlots(currentFilter);
    renderAdminTables();
    showToast('Demo data restored successfully!', 'success');
  }
}

/* ==========================================================================
   VIEW NAVIGATION
   ========================================================================== */

function switchView(viewId) {
  // Hide all views
  document.querySelectorAll('.view-section').forEach(view => {
    view.classList.remove('active');
  });

  // Deactivate all nav buttons
  document.querySelectorAll('.nav-btn').forEach(btn => {
    btn.classList.remove('active');
  });

  // Activate selected view
  const targetView = document.getElementById(viewId);
  if (targetView) {
    targetView.classList.add('active');
  }

  // Activate matching nav button
  if (viewId === 'slotsView') {
    document.getElementById('tabSlotsBtn')?.classList.add('active');
    renderSlots(currentFilter);
  } else if (viewId === 'lookupView') {
    document.getElementById('tabLookupBtn')?.classList.add('active');
  } else if (viewId === 'adminView') {
    document.getElementById('tabAdminBtn')?.classList.add('active');
    checkAdminAuthState();
  }

  // Scroll to top
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* ==========================================================================
   SLOT RENDERING & STATS
   ========================================================================== */

function renderSlots(filter = 'all') {
  currentFilter = filter;
  const slots = getSlots();
  const bookings = getBookings();
  const slotsGrid = document.getElementById('slotsGrid');
  if (!slotsGrid) return;

  // Calculate Live Stats
  const total = slots.length;
  const available = slots.filter(s => s.status === 'available').length;
  const booked = slots.filter(s => s.status === 'booked').length;

  document.getElementById('statTotalSlots').textContent = total;
  document.getElementById('statAvailableSlots').textContent = available;
  document.getElementById('statBookedSlots').textContent = booked;

  // Filter slots
  let filteredSlots = slots;
  if (filter === 'available') {
    filteredSlots = slots.filter(s => s.status === 'available');
  } else if (filter === 'booked') {
    filteredSlots = slots.filter(s => s.status === 'booked');
  }

  // Render cards
  if (filteredSlots.length === 0) {
    slotsGrid.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">🅿️</div>
        <h3>No Slots Found</h3>
        <p>There are no slots currently matching the "${filter}" filter.</p>
      </div>
    `;
    return;
  }

  slotsGrid.innerHTML = filteredSlots.map(slot => {
    const isAvailable = slot.status === 'available';
    const statusClass = isAvailable ? 'is-available' : 'is-booked';
    const badgeClass = isAvailable ? 'badge-available' : 'badge-booked';
    const statusText = isAvailable ? '🟢 Available' : '🔴 Booked';

    // Type icon
    let typeIcon = '🚗';
    if (slot.type === 'EV') typeIcon = '⚡';
    else if (slot.type === 'SUV') typeIcon = '🚙';
    else if (slot.type === 'Bike') typeIcon = '🏍️';

    // Info snippet
    let infoSnippet = '';
    if (isAvailable) {
      infoSnippet = `
        <div class="meta-row">
          <span class="meta-label">Condition:</span>
          <span class="meta-val text-green">Ready to Park</span>
        </div>
        <div class="meta-row">
          <span class="meta-label">Access:</span>
          <span class="meta-val">Immediate</span>
        </div>
      `;
    } else {
      const bInfo = bookings.find(b => b.bookingId === slot.bookingId);
      const bookedTime = bInfo ? `${bInfo.date} • ${formatTime12Hr(bInfo.time)}` : 'Reserved';
      const vehicleNum = bInfo ? bInfo.vehicleNumber : 'Occupied';
      infoSnippet = `
        <div class="meta-row">
          <span class="meta-label">Reserved:</span>
          <span class="meta-val">${bookedTime}</span>
        </div>
        <div class="meta-row">
          <span class="meta-label">Vehicle:</span>
          <span class="meta-val">${vehicleNum}</span>
        </div>
      `;
    }

    const actionButton = isAvailable
      ? `<button class="slot-action-btn btn-reserve" onclick="openBookingModal('${slot.id}')">
           <span>⚡</span> Reserve Now
         </button>`
      : `<button class="slot-action-btn btn-booked-disabled" disabled>
           <span>🔒</span> Slot Booked
         </button>`;

    return `
      <div class="slot-card ${statusClass}" data-slot-id="${slot.id}">
        <div class="slot-top-bar"></div>
        <div class="slot-card-header">
          <div>
            <h3 class="slot-name">${escapeHtml(slot.name)}</h3>
            <span class="slot-type-badge">${typeIcon} ${escapeHtml(slot.type)}</span>
          </div>
          <span class="slot-status-indicator ${badgeClass}">${statusText}</span>
        </div>

        <div class="slot-body">
          <div class="slot-meta">
            ${infoSnippet}
          </div>
        </div>

        <div class="slot-card-footer">
          ${actionButton}
        </div>
      </div>
    `;
  }).join('');
}

function filterSlots(status, buttonElement) {
  // Update button active state
  if (buttonElement) {
    const parent = buttonElement.parentElement;
    parent.querySelectorAll('.pill-btn').forEach(b => b.classList.remove('active'));
    buttonElement.classList.add('active');
  }
  renderSlots(status);
}

/* ==========================================================================
   BOOKING MODAL & FLOW
   ========================================================================== */

function openBookingModal(slotId) {
  const slots = getSlots();
  const slot = slots.find(s => s.id === slotId);

  if (!slot) {
    showToast('Selected slot was not found.', 'error');
    return;
  }

  if (slot.status === 'booked') {
    showToast('This slot is already booked!', 'error');
    return;
  }

  // Populate modal data
  document.getElementById('bookingSlotId').value = slot.id;
  document.getElementById('modalSlotTitle').textContent = `Reserve ${slot.name}`;
  document.getElementById('bannerSlotName').textContent = slot.name;
  document.getElementById('bannerSlotType').textContent = slot.type;

  // Set default date to today and minimum to today
  const today = getFutureDate(0);
  const dateInput = document.getElementById('bookDate');
  dateInput.value = today;
  dateInput.min = today;

  // Set default time to current time
  const timeInput = document.getElementById('bookTime');
  timeInput.value = getCurrentTime();

  // Reset text inputs
  document.getElementById('bookName').value = '';
  document.getElementById('bookPhone').value = '';
  document.getElementById('bookVehicle').value = '';
  document.getElementById('bookDuration').value = '2 Hours';

  // Open modal
  const modal = document.getElementById('bookingModal');
  modal.classList.add('open');
  modal.setAttribute('aria-hidden', 'false');

  // Focus on name
  setTimeout(() => {
    document.getElementById('bookName')?.focus();
  }, 100);
}

function closeBookingModal() {
  const modal = document.getElementById('bookingModal');
  modal.classList.remove('open');
  modal.setAttribute('aria-hidden', 'true');
}

function handleBookingSubmit(event) {
  event.preventDefault();

  const slotId = document.getElementById('bookingSlotId').value;
  const date = document.getElementById('bookDate').value;
  const time = document.getElementById('bookTime').value;
  const duration = document.getElementById('bookDuration').value;
  const name = document.getElementById('bookName').value.trim();
  const phone = document.getElementById('bookPhone').value.trim();
  const vehicle = document.getElementById('bookVehicle').value.trim().toUpperCase();

  // Basic Validation
  if (!slotId || !date || !time || !name || !phone || !vehicle) {
    showToast('Please fill in all required fields.', 'error');
    return;
  }

  const phoneRegex = /^[0-9]{10}$/;
  if (!phoneRegex.test(phone)) {
    showToast('Please enter a valid 10-digit phone number.', 'error');
    return;
  }

  const slots = getSlots();
  const slotIndex = slots.findIndex(s => s.id === slotId);

  if (slotIndex === -1) {
    showToast('Slot not found.', 'error');
    return;
  }

  if (slots[slotIndex].status === 'booked') {
    showToast('Sorry! This slot was just booked by someone else.', 'error');
    closeBookingModal();
    renderSlots(currentFilter);
    return;
  }

  // Generate Unique Booking ID: PRK-XXXXX (e.g., PRK-49182)
  const uniqueNum = Math.floor(10000 + Math.random() * 90000);
  const bookingId = `PRK-${uniqueNum}`;

  const slotName = slots[slotIndex].name;
  const slotType = slots[slotIndex].type;

  // Create booking object
  const newBooking = {
    bookingId,
    slotId,
    slotName,
    vehicleType: slotType,
    name,
    phone,
    vehicleNumber: vehicle,
    date,
    time,
    duration,
    timestamp: Date.now()
  };

  // Update Slot Status to Booked
  slots[slotIndex].status = 'booked';
  slots[slotIndex].bookingId = bookingId;

  // Save Bookings & Slots
  const bookings = getBookings();
  bookings.unshift(newBooking);

  saveSlots(slots);
  saveBookings(bookings);

  // Close booking modal
  closeBookingModal();

  // Re-render UI
  renderSlots(currentFilter);
  renderAdminTables();

  // Show Toast
  showToast(`Slot booked successfully! ID: ${bookingId}`, 'success');

  // Display Booking Confirmation Ticket
  showBookingConfirmation(newBooking);
}

/* ==========================================================================
   BOOKING CONFIRMATION MODAL & TICKET
   ========================================================================== */

function showBookingConfirmation(booking) {
  document.getElementById('ticketBookingId').textContent = booking.bookingId;
  document.getElementById('ticketSlotName').textContent = booking.slotName;
  document.getElementById('ticketVehicleType').textContent = booking.vehicleType || 'Standard';
  document.getElementById('ticketDate').textContent = booking.date;
  document.getElementById('ticketTime').textContent = `${formatTime12Hr(booking.time)} (${booking.duration})`;
  document.getElementById('ticketCustomerName').textContent = booking.name;
  document.getElementById('ticketCustomerPhone').textContent = booking.phone;
  document.getElementById('ticketVehicleNumber').textContent = booking.vehicleNumber;

  const confModal = document.getElementById('confirmationModal');
  confModal.classList.add('open');
  confModal.setAttribute('aria-hidden', 'false');
}

function closeConfirmationModal() {
  const confModal = document.getElementById('confirmationModal');
  confModal.classList.remove('open');
  confModal.setAttribute('aria-hidden', 'true');
}

function copyBookingId() {
  const bookingId = document.getElementById('ticketBookingId').textContent;
  if (navigator.clipboard) {
    navigator.clipboard.writeText(bookingId).then(() => {
      showToast('Booking ID copied to clipboard!', 'info');
    });
  } else {
    showToast(`Booking ID: ${bookingId}`, 'info');
  }
}

/* ==========================================================================
   FIND MY BOOKING (LOOKUP)
   ========================================================================== */

function showBookingConfirmationById(bookingId) {
  const bookings = getBookings();
  const booking = bookings.find(b => b.bookingId === bookingId);
  if (booking) {
    showBookingConfirmation(booking);
  } else {
    showToast('Booking details not found.', 'error');
  }
}

function handleBookingLookup(event) {
  event.preventDefault();
  const query = document.getElementById('lookupQuery').value.trim().toUpperCase();
  const resultContainer = document.getElementById('lookupResult');

  if (!query) return;

  const bookings = getBookings();
  const found = bookings.find(b =>
    b.bookingId.toUpperCase() === query ||
    b.vehicleNumber.toUpperCase() === query
  );

  if (!found) {
    resultContainer.innerHTML = `
      <div class="empty-state" style="padding: 2rem 1rem;">
        <div class="empty-icon">❌</div>
        <h3>No Booking Found</h3>
        <p>No active reservation found matching "<strong>${escapeHtml(query)}</strong>". Please check the Booking ID or vehicle number.</p>
      </div>
    `;
    return;
  }

  resultContainer.innerHTML = `
    <div class="parking-ticket" style="margin-top: 1rem;">
      <div class="ticket-header">
        <div class="ticket-brand">🅿️ ParkEase Digital Pass</div>
        <div class="ticket-badge">ACTIVE RESERVATION</div>
      </div>
      <div class="ticket-booking-id-block">
        <span class="ticket-label">BOOKING ID</span>
        <div class="ticket-booking-id">
          <span>${escapeHtml(found.bookingId)}</span>
        </div>
      </div>
      <div class="ticket-details-grid">
        <div class="ticket-detail-item">
          <span class="ticket-label">SLOT RESERVED</span>
          <span class="ticket-val highlight">${escapeHtml(found.slotName)}</span>
        </div>
        <div class="ticket-detail-item">
          <span class="ticket-label">VEHICLE TYPE</span>
          <span class="ticket-val">${escapeHtml(found.vehicleType)}</span>
        </div>
        <div class="ticket-detail-item">
          <span class="ticket-label">DATE</span>
          <span class="ticket-val">${escapeHtml(found.date)}</span>
        </div>
        <div class="ticket-detail-item">
          <span class="ticket-label">TIME & DURATION</span>
          <span class="ticket-val">${formatTime12Hr(found.time)} (${escapeHtml(found.duration)})</span>
        </div>
        <div class="ticket-detail-item">
          <span class="ticket-label">CUSTOMER NAME</span>
          <span class="ticket-val">${escapeHtml(found.name)}</span>
        </div>
        <div class="ticket-detail-item">
          <span class="ticket-label">PHONE NUMBER</span>
          <span class="ticket-val">${escapeHtml(found.phone)}</span>
        </div>
        <div class="ticket-detail-item full-width">
          <span class="ticket-label">VEHICLE NUMBER</span>
          <span class="ticket-val vehicle-plate">${escapeHtml(found.vehicleNumber)}</span>
        </div>
      </div>
      <div class="modal-footer flex-between" style="border:none; padding-top: 0.5rem; margin-top: 0.5rem;">
        <button class="btn btn-outline btn-sm" onclick="showBookingConfirmationById('${found.bookingId}')">
          🖨️ View Full Ticket
        </button>
        <button class="btn btn-outline-danger btn-sm" onclick="cancelBookingFromLookup('${found.bookingId}')">
          Cancel Reservation
        </button>
      </div>
    </div>
  `;
}

function cancelBookingFromLookup(bookingId) {
  if (confirm(`Are you sure you want to cancel booking ${bookingId}? The slot will be made available immediately.`)) {
    handleCancelBooking(bookingId);
    document.getElementById('lookupResult').innerHTML = '';
    document.getElementById('lookupQuery').value = '';
    showToast(`Booking ${bookingId} has been cancelled.`, 'info');
  }
}

/* ==========================================================================
   ADMIN DASHBOARD FUNCTIONALITY
   ========================================================================== */

function checkAdminAuthState() {
  const isUnlocked = sessionStorage.getItem('parkease_admin_unlocked') === 'true';
  const lockOverlay = document.getElementById('adminLockOverlay');
  const panelContent = document.getElementById('adminPanelContent');

  if (isUnlocked) {
    lockOverlay.style.display = 'none';
    panelContent.classList.remove('hidden');
    renderAdminTables();
  } else {
    lockOverlay.style.display = 'block';
    panelContent.classList.add('hidden');
    document.getElementById('adminPinInput').value = '';
  }
}

function handleAdminLogin(event) {
  event.preventDefault();
  const pin = document.getElementById('adminPinInput').value.trim();

  if (pin === ADMIN_PIN) {
    sessionStorage.setItem('parkease_admin_unlocked', 'true');
    checkAdminAuthState();
    showToast('Admin dashboard unlocked!', 'success');
  } else {
    showToast('Incorrect PIN! Try 1234.', 'error');
  }
}

function quickDemoLogin() {
  document.getElementById('adminPinInput').value = ADMIN_PIN;
  sessionStorage.setItem('parkease_admin_unlocked', 'true');
  checkAdminAuthState();
  showToast('Demo access granted!', 'success');
}

function lockAdminPanel() {
  sessionStorage.removeItem('parkease_admin_unlocked');
  checkAdminAuthState();
  showToast('Admin dashboard locked.', 'info');
}

function renderAdminTables() {
  const slots = getSlots();
  const bookings = getBookings();

  document.getElementById('adminSlotCount').textContent = slots.length;
  document.getElementById('adminBookingsCount').textContent = bookings.length;

  // Render Slots Table
  const slotsTableBody = document.getElementById('adminSlotsTableBody');
  if (slotsTableBody) {
    if (slots.length === 0) {
      slotsTableBody.innerHTML = `<tr><td colspan="5" style="text-align: center; color: var(--text-muted);">No slots configured. Add one above!</td></tr>`;
    } else {
      slotsTableBody.innerHTML = slots.map(slot => {
        const isAvail = slot.status === 'available';
        const badgeClass = isAvail ? 'badge-available' : 'badge-booked';
        const statusLabel = isAvail ? '🟢 Available' : '🔴 Booked';
        const toggleLabel = isAvail ? 'Mark Booked' : 'Mark Available';

        return `
          <tr>
            <td><strong>${escapeHtml(slot.name)}</strong></td>
            <td><span class="slot-type-badge">${escapeHtml(slot.type)}</span></td>
            <td>
              <span class="slot-status-indicator ${badgeClass}" style="cursor: pointer;" onclick="toggleSlotStatus('${slot.id}')" title="Click to change status">
                ${statusLabel}
              </span>
            </td>
            <td>
              ${slot.bookingId ? `<code>${escapeHtml(slot.bookingId)}</code>` : '<span style="color:var(--text-light);">-</span>'}
            </td>
            <td>
              <div class="table-actions">
                <button class="btn btn-outline btn-sm" onclick="toggleSlotStatus('${slot.id}')">
                  ${toggleLabel}
                </button>
                <button class="btn btn-outline-danger btn-sm" onclick="deleteSlot('${slot.id}')" title="Delete Slot">
                  🗑️ Delete
                </button>
              </div>
            </td>
          </tr>
        `;
      }).join('');
    }
  }

  // Render Bookings Table
  const bookingsTableBody = document.getElementById('adminBookingsTableBody');
  if (bookingsTableBody) {
    if (bookings.length === 0) {
      bookingsTableBody.innerHTML = `<tr><td colspan="7" style="text-align: center; color: var(--text-muted);">No bookings recorded yet.</td></tr>`;
    } else {
      bookingsTableBody.innerHTML = bookings.map(b => {
        return `
          <tr>
            <td><code>${escapeHtml(b.bookingId)}</code></td>
            <td><strong>${escapeHtml(b.slotName)}</strong></td>
            <td>${escapeHtml(b.name)}</td>
            <td>${escapeHtml(b.phone)}</td>
            <td><span class="vehicle-plate" style="font-size: 0.85rem; padding: 0.1rem 0.4rem;">${escapeHtml(b.vehicleNumber)}</span></td>
            <td>${escapeHtml(b.date)} • ${formatTime12Hr(b.time)} (${escapeHtml(b.duration)})</td>
            <td>
              <button class="btn btn-outline-danger btn-sm" onclick="handleCancelBooking('${b.bookingId}')">
                Cancel & Free Slot
              </button>
            </td>
          </tr>
        `;
      }).join('');
    }
  }
}

// Add New Slot
function handleAddSlot(event) {
  event.preventDefault();
  const nameInput = document.getElementById('newSlotName');
  const typeSelect = document.getElementById('newSlotType');
  const statusSelect = document.getElementById('newSlotStatus');

  const name = nameInput.value.trim();
  const type = typeSelect.value;
  const status = statusSelect.value;

  if (!name) return;

  const slots = getSlots();

  // Check duplicate slot name
  if (slots.some(s => s.name.toLowerCase() === name.toLowerCase())) {
    showToast(`A slot named "${name}" already exists!`, 'error');
    return;
  }

  // Generate unique slot id
  const id = 'slot-' + Date.now();
  const newSlot = {
    id,
    name,
    type,
    status,
    bookingId: null
  };

  slots.push(newSlot);
  saveSlots(slots);

  nameInput.value = '';
  renderSlots(currentFilter);
  renderAdminTables();
  showToast(`Added ${name} successfully!`, 'success');
}

// Toggle Slot Status (Available <-> Booked)
function toggleSlotStatus(slotId) {
  const slots = getSlots();
  const slot = slots.find(s => s.id === slotId);
  if (!slot) return;

  if (slot.status === 'available') {
    slot.status = 'booked';
    slot.bookingId = 'MANUAL-' + Math.floor(1000 + Math.random() * 9000);
    showToast(`${slot.name} is now marked Booked.`, 'info');
  } else {
    slot.status = 'available';
    // If it had a booking, remove it
    if (slot.bookingId) {
      const bookings = getBookings().filter(b => b.bookingId !== slot.bookingId);
      saveBookings(bookings);
    }
    slot.bookingId = null;
    showToast(`${slot.name} is now Available.`, 'success');
  }

  saveSlots(slots);
  renderSlots(currentFilter);
  renderAdminTables();
}

// Delete Slot
function deleteSlot(slotId) {
  const slots = getSlots();
  const slot = slots.find(s => s.id === slotId);
  if (!slot) return;

  if (confirm(`Are you sure you want to delete ${slot.name}? This cannot be undone.`)) {
    const updatedSlots = slots.filter(s => s.id !== slotId);
    // Remove any associated bookings
    if (slot.bookingId) {
      const bookings = getBookings().filter(b => b.bookingId !== slot.bookingId);
      saveBookings(bookings);
    }
    saveSlots(updatedSlots);
    renderSlots(currentFilter);
    renderAdminTables();
    showToast(`Deleted ${slot.name}.`, 'info');
  }
}

// Cancel Booking & Release Slot
function handleCancelBooking(bookingId) {
  if (confirm(`Cancel reservation ${bookingId} and release slot?`)) {
    const bookings = getBookings();
    const targetBooking = bookings.find(b => b.bookingId === bookingId);

    if (targetBooking) {
      // Release slot
      const slots = getSlots();
      const slot = slots.find(s => s.id === targetBooking.slotId || s.bookingId === bookingId);
      if (slot) {
        slot.status = 'available';
        slot.bookingId = null;
        saveSlots(slots);
      }
    }

    const updatedBookings = bookings.filter(b => b.bookingId !== bookingId);
    saveBookings(updatedBookings);

    renderSlots(currentFilter);
    renderAdminTables();
    showToast(`Booking ${bookingId} cancelled and slot released!`, 'success');
  }
}

/* ==========================================================================
   TOAST NOTIFICATION SYSTEM
   ========================================================================== */

function showToast(message, type = 'info') {
  const container = document.getElementById('toastContainer');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;

  let icon = 'ℹ️';
  if (type === 'success') icon = '✅';
  else if (type === 'error') icon = '⚠️';

  toast.innerHTML = `<span>${icon}</span><span>${escapeHtml(message)}</span>`;
  container.appendChild(toast);

  setTimeout(() => {
    toast.style.animation = 'slideOutToast 0.3s forwards ease';
    setTimeout(() => {
      toast.remove();
    }, 300);
  }, 3200);
}

/* ==========================================================================
   UTILITY & SECURITY HELPERS
   ========================================================================== */

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function escapeAttr(str) {
  if (!str) return '';
  return String(str)
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Close modals when clicking backdrop
window.addEventListener('click', (e) => {
  if (e.target.classList.contains('modal-backdrop')) {
    closeBookingModal();
    closeConfirmationModal();
  }
});

// Close modals with Escape key
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeBookingModal();
    closeConfirmationModal();
  }
});

/* ==========================================================================
   INITIALIZATION
   ========================================================================== */

document.addEventListener('DOMContentLoaded', () => {
  // Initial render of parking slots
  renderSlots('all');

  // Support direct hash navigation (e.g., #admin or #lookup)
  const hash = window.location.hash.toLowerCase();
  if (hash === '#admin' || hash === '#adminview') {
    switchView('adminView');
  } else if (hash === '#lookup' || hash === '#lookupview') {
    switchView('lookupView');
  }
});
