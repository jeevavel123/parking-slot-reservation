# 🅿️ ParkEase — Smart Multi-Location Parking Reservation System

A full-stack, responsive Car Parking Reservation web application built with **HTML5, CSS3, Vanilla JavaScript**, and a zero-dependency **Java 25 HTTP API + Persistent Relational Storage** backend (with an accompanying **MySQL 8.0 SQL schema**).

---

## ✨ Key Features

### Customer Experience
- **Multi-Location Hubs**: Browse and switch across multiple parking locations (`Downtown Central Plaza`, `Airport Express Terminal`, `CyberHub Tech Park & Mall`), each with its own hourly base rate and operating hours.
- **Date & Time-Based Availability**: Check live slot availability for any chosen **Location, Date, Start Time, and Duration** (1–24 hours).
- **Dynamic Parking Fee Calculation**: Automatically computes fees using location base rate × vehicle multiplier (`Bike 0.5x`, `Car 1.0x`, `SUV 1.25x`, `EV 1.4x`) × duration, verified authoritatively on the server.
- **User Accounts & Dashboard**: Register, sign in, update profile/default vehicle, track spending, filter booking history (`All`, `Confirmed`, `Cancelled`), and cancel reservations.
- **Digital Ticket & Scannable QR Code**: Every confirmed booking generates a cryptographically unique Booking ID (`PRK-YYMMDD-XXXXXX`) and an offline **ISO/IEC 18004 SVG QR Code** ready for printing.
- **Booking Lookup & Preserved History**: Search active or cancelled bookings by Booking ID or Vehicle Number; cancelled bookings remain preserved in history while immediately releasing the time slot.

### Security & Backend
- **Overlap Prevention**: Transactional write-locked reservation checks block double-booking or overlapping time windows on the same slot (`409 Conflict`).
- **Secure Authentication**: `PBKDF2WithHmacSHA256` password hashing with random salts and bearer session tokens (no hardcoded client-side admin PINs).
- **XSS & Input Hardening**: Strict server-side validation, HTML escaping, and delegated event listeners.
- **Persistent Database**: Atomic file-backed relational tables (`data/tables/*.json`) plus normalized SQL schema in [`database/schema.sql`](database/schema.sql).

### Admin Dashboard
- Server-authenticated admin portal (`POST /api/admin/login`).
- Live analytics (locations, total slots, confirmed/cancelled bookings, revenue).
- Add new parking locations and parking slots.
- Toggle slot operational status (`Available` ↔ `Maintenance`) and safely delete unused slots.
- View full customer booking history (including cancelled bookings) and cancel active reservations.

---

## 🚀 How to Run

### Prerequisites
- **Java JDK 17+** (tested with OpenJDK 25 — `start.ps1` automatically detects JDKs in `PATH`, `JAVA_HOME`, or `%USERPROFILE%\.jdks`).
- Zero external packages or frameworks required.

### Start the Full-Stack Server
Double-click **`start.bat`** or run in PowerShell:
```powershell
.\start.ps1
```
Then open in your browser:
- **Home / Parking Slots**: `http://localhost:5000/`
- **My Dashboard**: `http://localhost:5000/#dashboard`
- **Find Booking**: `http://localhost:5000/#lookup`
- **Admin Portal**: `http://localhost:5000/#admin`

---

## 🔑 Seeded Demo Accounts
- **Demo Customer**: `alex@parkease.com` / `User@123`
- **Administrator**: `admin@parkease.com` / `Admin@123`

---

## 🧪 Running Automated Tests
Compile and run the end-to-end integration test suite (covers auth, validation, fee math, overlap conflicts, cancellation history preservation, admin CRUD, and persistence across restarts):
```powershell
javac -d backend\build backend\src\*.java backend\test\ParkEaseTest.java
java -cp backend\build ParkEaseTest
```

---

## 🔌 REST API Endpoints

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Server health status |
| `GET` | `/api/locations` | List parking locations with live slot counts |
| `GET` | `/api/slots` | Query time-window availability & rates |
| `POST` | `/api/auth/register` | Register a new customer account |
| `POST` | `/api/auth/login` | Customer login |
| `POST` | `/api/auth/logout` | Invalidate session token |
| `GET` / `PUT` | `/api/auth/me`, `/api/auth/profile` | Get or update authenticated profile |
| `POST` | `/api/bookings` | Create booking (validates window, prevents overlap, computes fee) |
| `GET` | `/api/bookings/my` | Authenticated user's booking history |
| `GET` | `/api/bookings/lookup?q=` | Lookup reservation by Booking ID or Vehicle Number |
| `POST` | `/api/bookings/:id/cancel` | Cancel booking (preserves record as `cancelled`) |
| `POST` | `/api/admin/login` | Admin login |
| `GET` | `/api/admin/dashboard` | Admin analytics, locations, slots & full booking history |
| `POST` | `/api/admin/locations` | Add new parking location |
| `POST` | `/api/admin/slots` | Add new parking slot |
| `PATCH` / `DELETE` | `/api/admin/slots/:id` | Toggle maintenance status or delete unused slot |
| `POST` | `/api/admin/bookings/:id/cancel` | Admin cancel booking |

---

## 📂 Project Structure
```
parking slot/
├── index.html                 # Main responsive UI markup
├── style.css                  # Modern responsive & print stylesheet
├── app.js                     # Frontend API client, validation, fee & dashboard logic
├── qrcode.js                  # Self-contained offline ISO/IEC 18004 QR SVG generator
├── start.ps1 / start.bat      # One-click compile & server launcher
├── database/
│   └── schema.sql             # Normalized MySQL 8.0+ relational schema
└── backend/
    ├── src/
    │   ├── ParkEaseServer.java # HTTP API & static file server
    │   ├── Database.java       # Thread-safe persistent store & overlap engine
    │   ├── Models.java         # Domain models
    │   ├── SecurityUtil.java   # PBKDF2 hashing, unique ID & input validation
    │   └── JsonUtil.java       # Zero-dependency JSON parser/serializer
    └── test/
        └── ParkEaseTest.java   # End-to-end integration test suite
```
