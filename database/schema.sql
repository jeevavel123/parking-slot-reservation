-- ============================================================================
-- ParkEase Smart Parking Reservation System - Relational Database Schema
-- Compatible with MySQL 8.0+
-- ============================================================================

CREATE DATABASE IF NOT EXISTS parkease_db
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE parkease_db;

-- 1. Parking Locations
CREATE TABLE IF NOT EXISTS locations (
  id           VARCHAR(64) PRIMARY KEY,
  name         VARCHAR(120) NOT NULL UNIQUE,
  address      VARCHAR(255) NOT NULL,
  city         VARCHAR(80)  NOT NULL,
  base_rate    DECIMAL(10, 2) NOT NULL DEFAULT 50.00,
  currency     VARCHAR(8)   NOT NULL DEFAULT 'INR',
  open_hours   VARCHAR(64)  NOT NULL DEFAULT '24/7',
  created_at   BIGINT       NOT NULL
);

-- 2. Parking Slots (belonging to a Location)
CREATE TABLE IF NOT EXISTS parking_slots (
  id           VARCHAR(64) PRIMARY KEY,
  location_id  VARCHAR(64) NOT NULL,
  name         VARCHAR(64) NOT NULL,
  slot_type    ENUM('Car', 'SUV', 'EV', 'Bike') NOT NULL DEFAULT 'Car',
  status       ENUM('available', 'maintenance') NOT NULL DEFAULT 'available',
  hourly_rate  DECIMAL(10, 2) NULL,
  created_at   BIGINT NOT NULL,
  CONSTRAINT fk_slot_location
    FOREIGN KEY (location_id) REFERENCES locations(id) ON DELETE CASCADE,
  CONSTRAINT uq_location_slot_name
    UNIQUE (location_id, name)
);

-- 3. Users (Customers & Admins)
CREATE TABLE IF NOT EXISTS users (
  id               VARCHAR(64) PRIMARY KEY,
  name             VARCHAR(100) NOT NULL,
  email            VARCHAR(160) NOT NULL UNIQUE,
  phone            VARCHAR(20)  NOT NULL,
  default_vehicle  VARCHAR(32)  NULL,
  password_hash    VARCHAR(255) NOT NULL,
  password_salt    VARCHAR(128) NOT NULL,
  role             ENUM('user', 'admin') NOT NULL DEFAULT 'user',
  created_at       BIGINT       NOT NULL
);

-- 4. Bookings (Preserves full history including cancelled reservations)
CREATE TABLE IF NOT EXISTS bookings (
  booking_id       VARCHAR(32)  PRIMARY KEY,
  user_id          VARCHAR(64)  NULL,
  location_id      VARCHAR(64)  NOT NULL,
  location_name    VARCHAR(120) NOT NULL,
  slot_id          VARCHAR(64)  NOT NULL,
  slot_name        VARCHAR(64)  NOT NULL,
  vehicle_type     VARCHAR(20)  NOT NULL,
  customer_name    VARCHAR(100) NOT NULL,
  phone            VARCHAR(20)  NOT NULL,
  vehicle_number   VARCHAR(32)  NOT NULL,
  booking_date     DATE         NOT NULL,
  start_time       VARCHAR(5)   NOT NULL,
  duration_hours   INT          NOT NULL,
  start_epoch_min  BIGINT       NOT NULL,
  end_epoch_min    BIGINT       NOT NULL,
  hourly_rate      DECIMAL(10, 2) NOT NULL,
  total_fee        DECIMAL(10, 2) NOT NULL,
  status           ENUM('confirmed', 'cancelled', 'completed') NOT NULL DEFAULT 'confirmed',
  qr_payload       TEXT         NOT NULL,
  created_at       BIGINT       NOT NULL,
  cancelled_at     BIGINT       NULL,
  cancelled_by     VARCHAR(64)  NULL,
  CONSTRAINT fk_booking_user
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_booking_location
    FOREIGN KEY (location_id) REFERENCES locations(id) ON DELETE RESTRICT,
  CONSTRAINT fk_booking_slot
    FOREIGN KEY (slot_id) REFERENCES parking_slots(id) ON DELETE RESTRICT,
  INDEX idx_slot_window (slot_id, status, start_epoch_min, end_epoch_min),
  INDEX idx_user_bookings (user_id, created_at),
  INDEX idx_vehicle_lookup (vehicle_number)
);

-- 5. Auth Sessions
CREATE TABLE IF NOT EXISTS sessions (
  token        VARCHAR(128) PRIMARY KEY,
  user_id      VARCHAR(64)  NOT NULL,
  role         ENUM('user', 'admin') NOT NULL,
  created_at   BIGINT       NOT NULL,
  expires_at   BIGINT       NOT NULL,
  CONSTRAINT fk_session_user
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
