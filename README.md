# 🅿️ ParkEase - Responsive Parking Slot Reservation System

A clean, modern, and beginner-friendly Parking Slot Reservation Website built using pure **HTML5, CSS3, and Vanilla JavaScript** with **localStorage** persistence.

---

## ✨ Features Implemented

1. **Home Page with Parking Slots**:
   - Live slots overview with real-time statistics (Total Slots, Available Slots, Booked Slots).
   - Filter slots by status: **All**, **Available**, or **Booked**.
2. **Visual Slot Cards**:
   - Displays slots as modern cards: `Slot 1`, `Slot 2`, `Slot 3`, ..., `Slot 10`, etc.
   - Vehicle type indicators: 🚗 Standard Car, 🚙 SUV, ⚡ EV Charging, 🏍️ Bike.
3. **Color-Coded Status**:
   - 🟢 **Green** = Available (with clickable "Reserve Now" button).
   - 🔴 **Red** = Booked (shows reservation info and disabled status).
4. **Interactive Reservation Flow**:
   - Selecting any available slot opens a clean reservation modal with slot pre-selected.
   - Select reservation **Date** (past dates disabled) and **Time** (12-hour/24-hour friendly).
   - Select duration (1 hr, 2 hrs, 4 hrs, 8 hrs).
5. **Customer Details Form**:
   - Full Name, 10-digit Phone Number, and Vehicle Number plate input with validation.
6. **Unique Booking ID Generation**:
   - Generates a unique Booking ID upon submission (e.g., `PRK-72941`).
7. **Digital Booking Confirmation Ticket**:
   - Displays a printable/downloadable digital ticket receipt with:
     - **Unique Booking ID**
     - **Slot Number**
     - **Date and Time**
     - **Customer Name and Phone**
     - **Vehicle Number**
     - 📋 One-click **Copy Booking ID** button
     - 🖨️ **Print Pass** button
8. **Find My Booking (Lookup)**:
   - Search active bookings anytime using Booking ID or Vehicle Number.
   - View ticket pass or cancel reservation.
9. **Admin Dashboard (PIN: `1234`)**:
   - Secure access with quick demo unlock.
   - **Add Slot**: Add new slots with custom name, type (Car, SUV, EV, Bike), and initial status.
   - **Change Status**: Click to toggle any slot directly between Available and Booked.
   - **Delete Slot**: Remove any slot with confirmation.
   - **Manage Bookings**: View customer booking history and cancel/release slots.
   - **Reset Demo Data**: Easily restore original sample slots.
10. **Data Persistence**:
    - Uses browser `localStorage` to save all slots and reservations across page refreshes.
11. **Responsive Design**:
    - Optimized for mobile screens, tablets, and desktop displays.
    - Zero external frameworks or heavy libraries.

---

## 🚀 How to Run the Website

### Option 1: Double-click to open
Simply double-click `index.html` in your file explorer to open it directly in any modern browser (Chrome, Edge, Firefox, Safari).

### Option 2: Run with local server (Optional)
Using Python:
```bash
python -m http.server 8000
```
Then open `http://localhost:8000` in your web browser.

---

## 🔑 Demo Admin Credentials
- **PIN**: `1234`
- Or simply click the **"Click here for instant demo unlock"** link on the Admin login screen.

---

## 📂 Project Structure
```
parking slot/
├── index.html        # Main HTML structure & semantic layout
├── style.css         # Modern, responsive CSS styling & print rules
├── app.js            # Booking logic, admin controls & localStorage
└── README.md         # Documentation & guide
```
