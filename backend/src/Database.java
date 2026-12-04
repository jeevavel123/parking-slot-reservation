import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.concurrent.locks.ReentrantReadWriteLock;
import java.util.stream.Collectors;

/**
 * Thread-safe persistent relational data store backed by atomic JSON table files.
 * Enforces foreign keys, unique constraints, server-side fee calculation,
 * and strict overlapping-reservation prevention.
 */
public final class Database {

    public static final class ApiException extends RuntimeException {
        public final int statusCode;
        public final String code;

        public ApiException(int statusCode, String code, String message) {
            super(message);
            this.statusCode = statusCode;
            this.code = code;
        }
    }

    private static final long SESSION_TTL_MS = 24L * 60 * 60 * 1000;
    private static final Set<String> VALID_SLOT_TYPES = new HashSet<>(Arrays.asList("Car", "SUV", "EV", "Bike"));

    private final Path tablesDir;
    private final ReentrantReadWriteLock lock = new ReentrantReadWriteLock();

    private final List<Models.Location> locations = new ArrayList<>();
    private final List<Models.ParkingSlot> slots = new ArrayList<>();
    private final List<Models.User> users = new ArrayList<>();
    private final List<Models.Booking> bookings = new ArrayList<>();
    private final Map<String, Models.Session> sessions = new LinkedHashMap<>();

    public Database(Path dataRoot) throws IOException {
        this.tablesDir = dataRoot.resolve("tables");
        Files.createDirectories(tablesDir);
        loadAll();
        ensureSeedData();
    }

    /* ======================================================================
       PERSISTENCE (ATOMIC FILE WRITES)
       ====================================================================== */

    private void loadAll() throws IOException {
        lock.writeLock().lock();
        try {
            locations.clear();
            for (Object o : readTable("locations.json")) {
                locations.add(Models.Location.fromMap(asMap(o)));
            }
            slots.clear();
            for (Object o : readTable("slots.json")) {
                slots.add(Models.ParkingSlot.fromMap(asMap(o)));
            }
            users.clear();
            for (Object o : readTable("users.json")) {
                users.add(Models.User.fromMap(asMap(o)));
            }
            bookings.clear();
            for (Object o : readTable("bookings.json")) {
                bookings.add(Models.Booking.fromMap(asMap(o)));
            }
            sessions.clear();
            long now = System.currentTimeMillis();
            for (Object o : readTable("sessions.json")) {
                Models.Session s = Models.Session.fromMap(asMap(o));
                if (s.token != null && s.expiresAt > now) {
                    sessions.put(s.token, s);
                }
            }
        } finally {
            lock.writeLock().unlock();
        }
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> asMap(Object o) {
        return (Map<String, Object>) o;
    }

    private List<Object> readTable(String fileName) throws IOException {
        Path p = tablesDir.resolve(fileName);
        if (!Files.exists(p)) return new ArrayList<>();
        String content = new String(Files.readAllBytes(p), StandardCharsets.UTF_8);
        if (content.trim().isEmpty()) return new ArrayList<>();
        return JsonUtil.parseArray(content);
    }

    private void writeTable(String fileName, List<Map<String, Object>> rows) {
        Path target = tablesDir.resolve(fileName);
        Path temp = tablesDir.resolve(fileName + ".tmp");
        try {
            byte[] bytes = JsonUtil.toPrettyJson(rows).getBytes(StandardCharsets.UTF_8);
            Files.write(temp, bytes, StandardOpenOption.CREATE, StandardOpenOption.TRUNCATE_EXISTING);
            try {
                Files.move(temp, target, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
            } catch (AtomicMoveNotSupportedException e) {
                Files.move(temp, target, StandardCopyOption.REPLACE_EXISTING);
            }
        } catch (IOException e) {
            throw new IllegalStateException("Failed to persist table " + fileName, e);
        }
    }

    private void persistLocations() {
        writeTable("locations.json", locations.stream().map(Models.Location::toMap).collect(Collectors.toList()));
    }

    private void persistSlots() {
        writeTable("slots.json", slots.stream().map(Models.ParkingSlot::toMap).collect(Collectors.toList()));
    }

    private void persistUsers() {
        writeTable("users.json", users.stream().map(Models.User::toStorageMap).collect(Collectors.toList()));
    }

    private void persistBookings() {
        writeTable("bookings.json", bookings.stream().map(Models.Booking::toMap).collect(Collectors.toList()));
    }

    private void persistSessions() {
        writeTable("sessions.json", sessions.values().stream().map(Models.Session::toMap).collect(Collectors.toList()));
    }

    /* ======================================================================
       SEED DATA
       ====================================================================== */

    private void ensureSeedData() {
        lock.writeLock().lock();
        try {
            long now = System.currentTimeMillis();
            boolean changed = false;

            if (locations.isEmpty()) {
                locations.add(makeLocation("loc-downtown", "Downtown Central Plaza", "42 MG Road, Central Business District", "Bengaluru", 50.0, "24/7", now));
                locations.add(makeLocation("loc-airport", "Airport Express Terminal", "Terminal 1 Departures Deck, Level 2", "Mumbai", 80.0, "24/7", now));
                locations.add(makeLocation("loc-techpark", "CyberHub Tech Park & Mall", "HITEC City Phase 2, Gate B", "Hyderabad", 40.0, "06:00 - 23:30", now));
                persistLocations();
                changed = true;
            }

            if (slots.isEmpty()) {
                // Downtown: 8 slots
                String[] dtTypes = {"Car", "Car", "EV", "Car", "SUV", "Bike", "Car", "EV"};
                for (int i = 0; i < dtTypes.length; i++) {
                    slots.add(makeSlot("slot-dt-" + (i + 1), "loc-downtown", "Slot " + (i + 1), dtTypes[i], "available", now));
                }
                // Airport: 5 slots
                String[] apTypes = {"Car", "SUV", "EV", "Car", "SUV"};
                for (int i = 0; i < apTypes.length; i++) {
                    slots.add(makeSlot("slot-ap-" + (i + 1), "loc-airport", "A-" + (i + 1), apTypes[i], "available", now));
                }
                // TechPark: 5 slots
                String[] tpTypes = {"Car", "Bike", "Bike", "EV", "Car"};
                for (int i = 0; i < tpTypes.length; i++) {
                    slots.add(makeSlot("slot-tp-" + (i + 1), "loc-techpark", "TP-" + (i + 1), tpTypes[i], "available", now));
                }
                persistSlots();
                changed = true;
            }

            if (users.isEmpty()) {
                users.add(makeUser("usr-admin", "ParkEase Admin", "admin@parkease.com", "9999999999", "ADMIN-01", "Admin@123", "admin", now));
                users.add(makeUser("usr-demo", "Alex Rivera", "alex@parkease.com", "9876543210", "MH-12-AB-1234", "User@123", "user", now));
                persistUsers();
                changed = true;
            }

            if (bookings.isEmpty() && changed) {
                String tomorrow = LocalDate.now().plusDays(1).format(DateTimeFormatter.ISO_LOCAL_DATE);
                createBookingInternal("usr-demo", "slot-dt-4", "Alex Rivera", "9876543210", "MH-12-AB-1234", tomorrow, "10:00", 2);
                createBookingInternal("usr-demo", "slot-ap-3", "Alex Rivera", "9876543210", "DL-01-EV-9999", tomorrow, "14:00", 4);
            }
        } finally {
            lock.writeLock().unlock();
        }
    }

    private static Models.Location makeLocation(String id, String name, String address, String city, double baseRate, String hours, long now) {
        Models.Location l = new Models.Location();
        l.id = id;
        l.name = name;
        l.address = address;
        l.city = city;
        l.baseRate = baseRate;
        l.currency = "INR";
        l.openHours = hours;
        l.createdAt = now;
        return l;
    }

    private static Models.ParkingSlot makeSlot(String id, String locId, String name, String type, String status, long now) {
        Models.ParkingSlot s = new Models.ParkingSlot();
        s.id = id;
        s.locationId = locId;
        s.name = name;
        s.type = type;
        s.status = status;
        s.hourlyRateOverride = null;
        s.createdAt = now;
        return s;
    }

    private static Models.User makeUser(String id, String name, String email, String phone, String vehicle, String rawPwd, String role, long now) {
        Models.User u = new Models.User();
        u.id = id;
        u.name = name;
        u.email = email;
        u.phone = phone;
        u.defaultVehicle = vehicle;
        u.passwordSalt = SecurityUtil.generateSalt();
        u.passwordHash = SecurityUtil.hashPassword(rawPwd, u.passwordSalt);
        u.role = role;
        u.createdAt = now;
        return u;
    }

    /* ======================================================================
       FEE CALCULATION
       ====================================================================== */

    public static double getTypeMultiplier(String type) {
        if (type == null) return 1.0;
        switch (type) {
            case "Bike": return 0.5;
            case "SUV":  return 1.25;
            case "EV":   return 1.4;
            default:     return 1.0;
        }
    }

    public static double computeHourlyRate(Models.Location loc, Models.ParkingSlot slot) {
        if (slot.hourlyRateOverride != null && slot.hourlyRateOverride > 0) {
            return roundMoney(slot.hourlyRateOverride);
        }
        return roundMoney(loc.baseRate * getTypeMultiplier(slot.type));
    }

    private static double roundMoney(double val) {
        return Math.round(val * 100.0) / 100.0;
    }

    /* ======================================================================
       AUTH & USER OPERATIONS
       ====================================================================== */

    public Map<String, Object> registerUser(String name, String email, String phone, String defaultVehicle, String password) {
        String cleanName = SecurityUtil.validateName(name, "Full name");
        String cleanEmail = SecurityUtil.validateEmail(email);
        String cleanPhone = SecurityUtil.validatePhone(phone);
        String cleanVehicle = (defaultVehicle == null || defaultVehicle.trim().isEmpty())
                ? ""
                : SecurityUtil.validateVehicleNumber(defaultVehicle);

        if (password == null || password.length() < 6 || password.length() > 128) {
            throw new ApiException(400, "WEAK_PASSWORD", "Password must be at least 6 characters long.");
        }

        lock.writeLock().lock();
        try {
            for (Models.User existing : users) {
                if (existing.email.equalsIgnoreCase(cleanEmail)) {
                    throw new ApiException(409, "EMAIL_EXISTS", "An account with this email already exists.");
                }
            }
            long now = System.currentTimeMillis();
            Models.User user = makeUser(SecurityUtil.generateId("usr"), cleanName, cleanEmail, cleanPhone, cleanVehicle, password, "user", now);
            users.add(user);
            persistUsers();

            Models.Session session = createSessionLocked(user);
            Map<String, Object> resp = new LinkedHashMap<>();
            resp.put("token", session.token);
            resp.put("expiresAt", session.expiresAt);
            resp.put("user", user.toPublicMap());
            return resp;
        } finally {
            lock.writeLock().unlock();
        }
    }

    public Map<String, Object> login(String email, String password, boolean requireAdmin) {
        String cleanEmail = SecurityUtil.validateEmail(email);
        if (password == null || password.isEmpty()) {
            throw new ApiException(400, "MISSING_PASSWORD", "Password is required.");
        }

        lock.writeLock().lock();
        try {
            Models.User matched = null;
            for (Models.User u : users) {
                if (u.email.equalsIgnoreCase(cleanEmail)) {
                    matched = u;
                    break;
                }
            }
            if (matched == null || !SecurityUtil.verifyPassword(password, matched.passwordSalt, matched.passwordHash)) {
                throw new ApiException(401, "INVALID_CREDENTIALS", "Invalid email or password.");
            }
            if (requireAdmin && !"admin".equals(matched.role)) {
                throw new ApiException(403, "FORBIDDEN", "Administrator privileges required.");
            }

            Models.Session session = createSessionLocked(matched);
            Map<String, Object> resp = new LinkedHashMap<>();
            resp.put("token", session.token);
            resp.put("expiresAt", session.expiresAt);
            resp.put("user", matched.toPublicMap());
            return resp;
        } finally {
            lock.writeLock().unlock();
        }
    }

    private Models.Session createSessionLocked(Models.User user) {
        long now = System.currentTimeMillis();
        // Prune expired sessions
        sessions.entrySet().removeIf(e -> e.getValue().expiresAt <= now);

        Models.Session s = new Models.Session();
        s.token = SecurityUtil.generateSessionToken();
        s.userId = user.id;
        s.role = user.role;
        s.createdAt = now;
        s.expiresAt = now + SESSION_TTL_MS;
        sessions.put(s.token, s);
        persistSessions();
        return s;
    }

    public void logout(String token) {
        if (token == null || token.isEmpty()) return;
        lock.writeLock().lock();
        try {
            if (sessions.remove(token) != null) {
                persistSessions();
            }
        } finally {
            lock.writeLock().unlock();
        }
    }

    public Models.User authenticate(String token) {
        if (token == null || token.trim().isEmpty()) return null;
        lock.readLock().lock();
        try {
            Models.Session s = sessions.get(token.trim());
            if (s == null || s.expiresAt <= System.currentTimeMillis()) {
                return null;
            }
            for (Models.User u : users) {
                if (u.id.equals(s.userId)) return u;
            }
            return null;
        } finally {
            lock.readLock().unlock();
        }
    }

    public Models.User requireAuth(String token) {
        Models.User u = authenticate(token);
        if (u == null) {
            throw new ApiException(401, "UNAUTHORIZED", "Please sign in to continue.");
        }
        return u;
    }

    public Models.User requireAdmin(String token) {
        Models.User u = requireAuth(token);
        if (!"admin".equals(u.role)) {
            throw new ApiException(403, "FORBIDDEN", "Administrator access required.");
        }
        return u;
    }

    public Map<String, Object> updateProfile(String token, String name, String phone, String defaultVehicle) {
        Models.User authUser = requireAuth(token);
        String cleanName = SecurityUtil.validateName(name, "Full name");
        String cleanPhone = SecurityUtil.validatePhone(phone);
        String cleanVehicle = (defaultVehicle == null || defaultVehicle.trim().isEmpty())
                ? ""
                : SecurityUtil.validateVehicleNumber(defaultVehicle);

        lock.writeLock().lock();
        try {
            for (Models.User u : users) {
                if (u.id.equals(authUser.id)) {
                    u.name = cleanName;
                    u.phone = cleanPhone;
                    u.defaultVehicle = cleanVehicle;
                    persistUsers();
                    return u.toPublicMap();
                }
            }
            throw new ApiException(404, "USER_NOT_FOUND", "User not found.");
        } finally {
            lock.writeLock().unlock();
        }
    }

    /* ======================================================================
       LOCATIONS & TIME-BASED AVAILABILITY
       ====================================================================== */

    public List<Map<String, Object>> getLocationsWithStats() {
        lock.readLock().lock();
        try {
            LocalDateTime now = LocalDateTime.now();
            long wStart = SecurityUtil.toEpochMinutes(now);
            long wEnd = SecurityUtil.toEpochMinutes(now.plusHours(2));

            List<Map<String, Object>> result = new ArrayList<>();
            for (Models.Location loc : locations) {
                Map<String, Object> m = loc.toMap();
                List<Models.ParkingSlot> locSlots = slots.stream()
                        .filter(s -> s.locationId.equals(loc.id))
                        .collect(Collectors.toList());
                int total = locSlots.size();
                int availableNow = 0;
                for (Models.ParkingSlot s : locSlots) {
                    if ("available".equals(s.status) && findOverlapLocked(s.id, wStart, wEnd) == null) {
                        availableNow++;
                    }
                }
                m.put("totalSlots", total);
                m.put("availableNow", availableNow);
                result.add(m);
            }
            return result;
        } finally {
            lock.readLock().unlock();
        }
    }

    public Map<String, Object> queryAvailability(String locationId, String dateStr, String timeStr, int durationHours, String statusFilter) {
        if (durationHours < 1 || durationHours > 24) {
            throw new ApiException(400, "INVALID_DURATION", "Duration must be between 1 and 24 hours.");
        }
        LocalDateTime windowStart;
        if (dateStr == null || dateStr.trim().isEmpty() || timeStr == null || timeStr.trim().isEmpty()) {
            windowStart = LocalDateTime.now();
        } else {
            windowStart = SecurityUtil.parseBookingStart(dateStr, timeStr);
        }
        LocalDateTime windowEnd = windowStart.plusHours(durationHours);
        long wStart = SecurityUtil.toEpochMinutes(windowStart);
        long wEnd = SecurityUtil.toEpochMinutes(windowEnd);

        lock.readLock().lock();
        try {
            Map<String, Models.Location> locMap = new LinkedHashMap<>();
            for (Models.Location l : locations) locMap.put(l.id, l);

            List<Map<String, Object>> slotViews = new ArrayList<>();
            int total = 0;
            int availableCount = 0;
            int bookedCount = 0;

            for (Models.ParkingSlot s : slots) {
                if (locationId != null && !locationId.isEmpty() && !"all".equals(locationId) && !s.locationId.equals(locationId)) {
                    continue;
                }
                Models.Location loc = locMap.get(s.locationId);
                if (loc == null) continue;

                total++;
                Models.Booking conflict = findOverlapLocked(s.id, wStart, wEnd);
                String effectiveStatus;
                if ("maintenance".equals(s.status)) {
                    effectiveStatus = "maintenance";
                    bookedCount++;
                } else if (conflict != null) {
                    effectiveStatus = "booked";
                    bookedCount++;
                } else {
                    effectiveStatus = "available";
                    availableCount++;
                }

                if (statusFilter != null && !statusFilter.isEmpty() && !"all".equals(statusFilter)) {
                    if ("booked".equals(statusFilter) && !"booked".equals(effectiveStatus) && !"maintenance".equals(effectiveStatus)) {
                        continue;
                    }
                    if ("available".equals(statusFilter) && !"available".equals(effectiveStatus)) {
                        continue;
                    }
                }

                double rate = computeHourlyRate(loc, s);
                Map<String, Object> item = new LinkedHashMap<>();
                item.put("id", s.id);
                item.put("locationId", s.locationId);
                item.put("locationName", loc.name);
                item.put("locationAddress", loc.address);
                item.put("name", s.name);
                item.put("type", s.type);
                item.put("operationalStatus", s.status);
                item.put("effectiveStatus", effectiveStatus);
                item.put("hourlyRate", rate);
                item.put("estimatedTotalFee", roundMoney(rate * durationHours));
                item.put("currency", loc.currency);
                if (conflict != null) {
                    // Expose only non-PII slot occupancy window
                    Map<String, Object> occ = new LinkedHashMap<>();
                    occ.put("date", conflict.date);
                    occ.put("time", conflict.time);
                    occ.put("durationHours", conflict.durationHours);
                    occ.put("vehicleTag", maskVehicle(conflict.vehicleNumber));
                    item.put("reservedWindow", occ);
                }
                slotViews.add(item);
            }

            Map<String, Object> stats = new LinkedHashMap<>();
            stats.put("total", total);
            stats.put("available", availableCount);
            stats.put("booked", bookedCount);

            Map<String, Object> window = new LinkedHashMap<>();
            window.put("date", windowStart.toLocalDate().format(DateTimeFormatter.ISO_LOCAL_DATE));
            window.put("time", windowStart.toLocalTime().format(DateTimeFormatter.ofPattern("HH:mm")));
            window.put("durationHours", durationHours);

            Map<String, Object> resp = new LinkedHashMap<>();
            resp.put("stats", stats);
            resp.put("window", window);
            resp.put("slots", slotViews);
            return resp;
        } finally {
            lock.readLock().unlock();
        }
    }

    private static String maskVehicle(String veh) {
        if (veh == null || veh.length() <= 4) return "OCCUPIED";
        return "•••• " + veh.substring(veh.length() - 4);
    }

    private Models.Booking findOverlapLocked(String slotId, long newStartMin, long newEndMin) {
        for (Models.Booking b : bookings) {
            if (!b.slotId.equals(slotId)) continue;
            if (!"confirmed".equals(b.status)) continue;
            if (b.startEpochMin < newEndMin && newStartMin < b.endEpochMin) {
                return b;
            }
        }
        return null;
    }

    /* ======================================================================
       BOOKINGS (CREATE, LOOKUP, HISTORY, CANCEL)
       ====================================================================== */

    public Map<String, Object> createBooking(String authToken, String slotId, String name, String phone, String vehicleNumber,
                                             String dateStr, String timeStr, int durationHours) {
        Models.User user = authenticate(authToken);

        String cleanName = SecurityUtil.validateName(name, "Customer name");
        String cleanPhone = SecurityUtil.validatePhone(phone);
        String cleanVehicle = SecurityUtil.validateVehicleNumber(vehicleNumber);

        if (slotId == null || slotId.trim().isEmpty()) {
            throw new ApiException(400, "MISSING_SLOT", "Please select a parking slot.");
        }
        if (durationHours < 1 || durationHours > 24) {
            throw new ApiException(400, "INVALID_DURATION", "Duration must be between 1 and 24 hours.");
        }

        LocalDateTime startDt = SecurityUtil.parseBookingStart(dateStr, timeStr);
        LocalDateTime now = LocalDateTime.now().minusMinutes(2); // 2-minute clock skew grace
        if (startDt.isBefore(now)) {
            throw new ApiException(400, "PAST_DATETIME", "Booking date and time cannot be in the past.");
        }
        if (startDt.isAfter(LocalDateTime.now().plusDays(90))) {
            throw new ApiException(400, "TOO_FAR_FUTURE", "Reservations can only be made up to 90 days in advance.");
        }

        lock.writeLock().lock();
        try {
            return createBookingInternal(
                    user != null ? user.id : null,
                    slotId.trim(),
                    cleanName,
                    cleanPhone,
                    cleanVehicle,
                    startDt.toLocalDate().format(DateTimeFormatter.ISO_LOCAL_DATE),
                    startDt.toLocalTime().format(DateTimeFormatter.ofPattern("HH:mm")),
                    durationHours
            ).toMap();
        } finally {
            lock.writeLock().unlock();
        }
    }

    private Models.Booking createBookingInternal(String userId, String slotId, String name, String phone, String vehicleNumber,
                                                 String dateStr, String timeStr, int durationHours) {
        Models.ParkingSlot slot = null;
        for (Models.ParkingSlot s : slots) {
            if (s.id.equals(slotId)) { slot = s; break; }
        }
        if (slot == null) {
            throw new ApiException(404, "SLOT_NOT_FOUND", "Selected parking slot does not exist.");
        }
        if ("maintenance".equals(slot.status)) {
            throw new ApiException(409, "SLOT_MAINTENANCE", "This slot is currently marked unavailable by administration.");
        }

        Models.Location loc = null;
        for (Models.Location l : locations) {
            if (l.id.equals(slot.locationId)) { loc = l; break; }
        }
        if (loc == null) {
            throw new ApiException(404, "LOCATION_NOT_FOUND", "Parking location not found.");
        }

        LocalDateTime startDt = SecurityUtil.parseBookingStart(dateStr, timeStr);
        LocalDateTime endDt = startDt.plusHours(durationHours);
        long startMin = SecurityUtil.toEpochMinutes(startDt);
        long endMin = SecurityUtil.toEpochMinutes(endDt);

        Models.Booking conflict = findOverlapLocked(slot.id, startMin, endMin);
        if (conflict != null) {
            throw new ApiException(409, "SLOT_OVERLAP",
                    String.format("%s is already booked on %s at %s for %d hour(s). Please choose another time or slot.",
                            slot.name, conflict.date, conflict.time, conflict.durationHours));
        }

        Set<String> existingIds = bookings.stream().map(b -> b.bookingId).collect(Collectors.toSet());
        String bookingId = SecurityUtil.generateUniqueBookingId(existingIds);

        double hourlyRate = computeHourlyRate(loc, slot);
        double totalFee = roundMoney(hourlyRate * durationHours);

        Models.Booking b = new Models.Booking();
        b.bookingId = bookingId;
        b.userId = userId;
        b.locationId = loc.id;
        b.locationName = loc.name;
        b.slotId = slot.id;
        b.slotName = slot.name;
        b.vehicleType = slot.type;
        b.customerName = name;
        b.phone = phone;
        b.vehicleNumber = vehicleNumber;
        b.date = dateStr;
        b.time = timeStr;
        b.durationHours = durationHours;
        b.startEpochMin = startMin;
        b.endEpochMin = endMin;
        b.hourlyRate = hourlyRate;
        b.totalFee = totalFee;
        b.status = "confirmed";
        b.qrPayload = String.format("PARKEASE|ID:%s|LOC:%s|SLOT:%s|DATE:%s|TIME:%s|DUR:%dH|VEH:%s|FEE:INR%.0f",
                bookingId, loc.name, slot.name, dateStr, timeStr, durationHours, vehicleNumber, totalFee);
        b.createdAt = System.currentTimeMillis();
        b.cancelledAt = null;
        b.cancelledBy = null;

        bookings.add(0, b);
        persistBookings();
        return b;
    }

    public List<Map<String, Object>> getUserBookings(String token) {
        Models.User user = requireAuth(token);
        lock.readLock().lock();
        try {
            return bookings.stream()
                    .filter(b -> user.id.equals(b.userId))
                    .map(Models.Booking::toMap)
                    .collect(Collectors.toList());
        } finally {
            lock.readLock().unlock();
        }
    }

    public List<Map<String, Object>> lookupBookings(String query, String token) {
        if (query == null || query.trim().isEmpty()) {
            throw new ApiException(400, "EMPTY_QUERY", "Please enter a Booking ID or Vehicle Number.");
        }
        String q = SecurityUtil.sanitizeText(query).toUpperCase();
        Models.User caller = authenticate(token);

        lock.readLock().lock();
        try {
            List<Map<String, Object>> matches = new ArrayList<>();
            for (Models.Booking b : bookings) {
                if (b.bookingId.equalsIgnoreCase(q) || b.vehicleNumber.equalsIgnoreCase(q)) {
                    Map<String, Object> m = b.toMap();
                    // Mask phone if caller is not the booking owner or admin
                    boolean isOwnerOrAdmin = caller != null && ("admin".equals(caller.role) || caller.id.equals(b.userId));
                    if (!isOwnerOrAdmin && b.phone != null && b.phone.length() >= 4) {
                        m.put("phone", "••••••" + b.phone.substring(b.phone.length() - 4));
                    }
                    matches.add(m);
                }
            }
            return matches;
        } finally {
            lock.readLock().unlock();
        }
    }

    public Map<String, Object> cancelBooking(String bookingId, String token, String verifyPhone) {
        if (bookingId == null || bookingId.trim().isEmpty()) {
            throw new ApiException(400, "INVALID_BOOKING_ID", "Booking ID is required.");
        }
        Models.User caller = authenticate(token);

        lock.writeLock().lock();
        try {
            Models.Booking target = null;
            for (Models.Booking b : bookings) {
                if (b.bookingId.equalsIgnoreCase(bookingId.trim())) {
                    target = b;
                    break;
                }
            }
            if (target == null) {
                throw new ApiException(404, "BOOKING_NOT_FOUND", "Booking not found.");
            }
            if ("cancelled".equals(target.status)) {
                throw new ApiException(409, "ALREADY_CANCELLED", "This booking is already cancelled.");
            }

            boolean authorized = false;
            String actor = "guest";
            if (caller != null) {
                if ("admin".equals(caller.role)) {
                    authorized = true;
                    actor = "admin:" + caller.email;
                } else if (caller.id.equals(target.userId)) {
                    authorized = true;
                    actor = "user:" + caller.email;
                }
            }
            if (!authorized && verifyPhone != null && !verifyPhone.trim().isEmpty()) {
                String cleanVerify = verifyPhone.replaceAll("[^0-9]", "");
                if (cleanVerify.equals(target.phone)) {
                    authorized = true;
                    actor = "guest-phone-verified";
                }
            }
            if (!authorized) {
                throw new ApiException(403, "CANCELLATION_DENIED",
                        "Please sign in as the booking owner or enter the registered phone number to cancel.");
            }

            target.status = "cancelled";
            target.cancelledAt = System.currentTimeMillis();
            target.cancelledBy = actor;
            persistBookings();
            return target.toMap();
        } finally {
            lock.writeLock().unlock();
        }
    }

    /* ======================================================================
       ADMIN OPERATIONS
       ====================================================================== */

    public Map<String, Object> getAdminDashboard(String token) {
        requireAdmin(token);
        lock.readLock().lock();
        try {
            LocalDateTime now = LocalDateTime.now();
            long wStart = SecurityUtil.toEpochMinutes(now);
            long wEnd = SecurityUtil.toEpochMinutes(now.plusHours(2));

            Map<String, Models.Location> locMap = new LinkedHashMap<>();
            for (Models.Location l : locations) locMap.put(l.id, l);

            List<Map<String, Object>> slotRows = new ArrayList<>();
            for (Models.ParkingSlot s : slots) {
                Models.Location loc = locMap.get(s.locationId);
                Map<String, Object> row = s.toMap();
                row.put("locationName", loc != null ? loc.name : "Unknown");
                row.put("hourlyRate", loc != null ? computeHourlyRate(loc, s) : 50.0);
                Models.Booking activeNow = findOverlapLocked(s.id, wStart, wEnd);
                row.put("activeBookingId", activeNow != null ? activeNow.bookingId : null);
                slotRows.add(row);
            }

            long confirmedCount = bookings.stream().filter(b -> "confirmed".equals(b.status)).count();
            long cancelledCount = bookings.stream().filter(b -> "cancelled".equals(b.status)).count();
            double totalRevenue = bookings.stream()
                    .filter(b -> "confirmed".equals(b.status))
                    .mapToDouble(b -> b.totalFee)
                    .sum();

            Map<String, Object> analytics = new LinkedHashMap<>();
            analytics.put("totalLocations", locations.size());
            analytics.put("totalSlots", slots.size());
            analytics.put("confirmedBookings", confirmedCount);
            analytics.put("cancelledBookings", cancelledCount);
            analytics.put("totalRevenue", roundMoney(totalRevenue));
            analytics.put("registeredUsers", users.stream().filter(u -> "user".equals(u.role)).count());

            Map<String, Object> resp = new LinkedHashMap<>();
            resp.put("analytics", analytics);
            resp.put("locations", getLocationsWithStats());
            resp.put("slots", slotRows);
            resp.put("bookings", bookings.stream().map(Models.Booking::toMap).collect(Collectors.toList()));
            return resp;
        } finally {
            lock.readLock().unlock();
        }
    }

    public Map<String, Object> addLocation(String token, String name, String address, String city, double baseRate, String openHours) {
        requireAdmin(token);
        String cleanName = SecurityUtil.validateName(name, "Location name");
        String cleanAddr = SecurityUtil.sanitizeText(address);
        String cleanCity = SecurityUtil.validateName(city, "City");
        if (cleanAddr.length() < 4 || cleanAddr.length() > 200) {
            throw new ApiException(400, "INVALID_ADDRESS", "Address must be 4-200 characters.");
        }
        if (baseRate <= 0 || baseRate > 10000) {
            throw new ApiException(400, "INVALID_RATE", "Base hourly rate must be between 1 and 10,000.");
        }

        lock.writeLock().lock();
        try {
            for (Models.Location l : locations) {
                if (l.name.equalsIgnoreCase(cleanName)) {
                    throw new ApiException(409, "LOCATION_EXISTS", "A location with this name already exists.");
                }
            }
            Models.Location loc = makeLocation(
                    SecurityUtil.generateId("loc"),
                    cleanName,
                    cleanAddr,
                    cleanCity,
                    roundMoney(baseRate),
                    (openHours == null || openHours.trim().isEmpty()) ? "24/7" : SecurityUtil.sanitizeText(openHours),
                    System.currentTimeMillis()
            );
            locations.add(loc);
            persistLocations();
            return loc.toMap();
        } finally {
            lock.writeLock().unlock();
        }
    }

    public Map<String, Object> addSlot(String token, String locationId, String name, String type, String status, Double hourlyRateOverride) {
        requireAdmin(token);
        String cleanName = SecurityUtil.validateSlotName(name);
        if (!VALID_SLOT_TYPES.contains(type)) {
            throw new ApiException(400, "INVALID_SLOT_TYPE", "Slot type must be Car, SUV, EV, or Bike.");
        }
        String cleanStatus = "maintenance".equals(status) ? "maintenance" : "available";
        if (hourlyRateOverride != null && (hourlyRateOverride <= 0 || hourlyRateOverride > 10000)) {
            throw new ApiException(400, "INVALID_RATE", "Custom rate must be positive.");
        }

        lock.writeLock().lock();
        try {
            Models.Location loc = null;
            for (Models.Location l : locations) {
                if (l.id.equals(locationId)) { loc = l; break; }
            }
            if (loc == null) {
                throw new ApiException(404, "LOCATION_NOT_FOUND", "Selected location does not exist.");
            }
            for (Models.ParkingSlot s : slots) {
                if (s.locationId.equals(locationId) && s.name.equalsIgnoreCase(cleanName)) {
                    throw new ApiException(409, "DUPLICATE_SLOT", "A slot named \"" + cleanName + "\" already exists at this location.");
                }
            }

            Models.ParkingSlot s = makeSlot(SecurityUtil.generateId("slot"), locationId, cleanName, type, cleanStatus, System.currentTimeMillis());
            s.hourlyRateOverride = hourlyRateOverride != null ? roundMoney(hourlyRateOverride) : null;
            slots.add(s);
            persistSlots();

            Map<String, Object> out = s.toMap();
            out.put("locationName", loc.name);
            out.put("hourlyRate", computeHourlyRate(loc, s));
            return out;
        } finally {
            lock.writeLock().unlock();
        }
    }

    public Map<String, Object> updateSlotStatus(String token, String slotId, String newStatus) {
        requireAdmin(token);
        if (!"available".equals(newStatus) && !"maintenance".equals(newStatus)) {
            throw new ApiException(400, "INVALID_STATUS", "Status must be 'available' or 'maintenance'.");
        }
        lock.writeLock().lock();
        try {
            for (Models.ParkingSlot s : slots) {
                if (s.id.equals(slotId)) {
                    s.status = newStatus;
                    persistSlots();
                    return s.toMap();
                }
            }
            throw new ApiException(404, "SLOT_NOT_FOUND", "Slot not found.");
        } finally {
            lock.writeLock().unlock();
        }
    }

    public void deleteSlot(String token, String slotId) {
        requireAdmin(token);
        lock.writeLock().lock();
        try {
            Models.ParkingSlot target = null;
            for (Models.ParkingSlot s : slots) {
                if (s.id.equals(slotId)) { target = s; break; }
            }
            if (target == null) {
                throw new ApiException(404, "SLOT_NOT_FOUND", "Slot not found.");
            }
            long nowMin = SecurityUtil.toEpochMinutes(LocalDateTime.now());
            for (Models.Booking b : bookings) {
                if (b.slotId.equals(slotId) && "confirmed".equals(b.status) && b.endEpochMin > nowMin) {
                    throw new ApiException(409, "SLOT_HAS_ACTIVE_BOOKINGS",
                            "Cannot delete slot while it has active confirmed bookings. Cancel them first.");
                }
            }
            slots.remove(target);
            persistSlots();
        } finally {
            lock.writeLock().unlock();
        }
    }
}
