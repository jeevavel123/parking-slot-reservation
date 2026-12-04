import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Domain models for ParkEase persisted entities.
 */
public final class Models {

    private Models() {}

    public static final class Location {
        public String id;
        public String name;
        public String address;
        public String city;
        public double baseRate;
        public String currency;
        public String openHours;
        public long createdAt;

        public Map<String, Object> toMap() {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", id);
            m.put("name", name);
            m.put("address", address);
            m.put("city", city);
            m.put("baseRate", baseRate);
            m.put("currency", currency);
            m.put("openHours", openHours);
            m.put("createdAt", createdAt);
            return m;
        }

        public static Location fromMap(Map<String, Object> m) {
            Location loc = new Location();
            loc.id = JsonUtil.str(m, "id");
            loc.name = JsonUtil.str(m, "name");
            loc.address = JsonUtil.str(m, "address");
            loc.city = JsonUtil.str(m, "city");
            loc.baseRate = JsonUtil.doubleVal(m, "baseRate", 50.0);
            loc.currency = JsonUtil.str(m, "currency");
            if (loc.currency == null) loc.currency = "INR";
            loc.openHours = JsonUtil.str(m, "openHours");
            if (loc.openHours == null) loc.openHours = "24/7";
            loc.createdAt = JsonUtil.longVal(m, "createdAt", System.currentTimeMillis());
            return loc;
        }
    }

    public static final class ParkingSlot {
        public String id;
        public String locationId;
        public String name;
        public String type;   // Car, SUV, EV, Bike
        public String status; // available, maintenance
        public Double hourlyRateOverride;
        public long createdAt;

        public Map<String, Object> toMap() {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", id);
            m.put("locationId", locationId);
            m.put("name", name);
            m.put("type", type);
            m.put("status", status);
            m.put("hourlyRateOverride", hourlyRateOverride);
            m.put("createdAt", createdAt);
            return m;
        }

        public static ParkingSlot fromMap(Map<String, Object> m) {
            ParkingSlot s = new ParkingSlot();
            s.id = JsonUtil.str(m, "id");
            s.locationId = JsonUtil.str(m, "locationId");
            s.name = JsonUtil.str(m, "name");
            s.type = JsonUtil.str(m, "type");
            s.status = JsonUtil.str(m, "status");
            if (s.status == null || (!s.status.equals("available") && !s.status.equals("maintenance"))) {
                s.status = "available";
            }
            s.hourlyRateOverride = JsonUtil.nullableDouble(m, "hourlyRateOverride");
            s.createdAt = JsonUtil.longVal(m, "createdAt", System.currentTimeMillis());
            return s;
        }
    }

    public static final class User {
        public String id;
        public String name;
        public String email;
        public String phone;
        public String defaultVehicle;
        public String passwordHash;
        public String passwordSalt;
        public String role; // user, admin
        public long createdAt;

        public Map<String, Object> toStorageMap() {
            Map<String, Object> m = toPublicMap();
            m.put("passwordHash", passwordHash);
            m.put("passwordSalt", passwordSalt);
            return m;
        }

        public Map<String, Object> toPublicMap() {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", id);
            m.put("name", name);
            m.put("email", email);
            m.put("phone", phone);
            m.put("defaultVehicle", defaultVehicle);
            m.put("role", role);
            m.put("createdAt", createdAt);
            return m;
        }

        public static User fromMap(Map<String, Object> m) {
            User u = new User();
            u.id = JsonUtil.str(m, "id");
            u.name = JsonUtil.str(m, "name");
            u.email = JsonUtil.str(m, "email");
            u.phone = JsonUtil.str(m, "phone");
            u.defaultVehicle = JsonUtil.str(m, "defaultVehicle");
            u.passwordHash = JsonUtil.str(m, "passwordHash");
            u.passwordSalt = JsonUtil.str(m, "passwordSalt");
            u.role = JsonUtil.str(m, "role");
            if (u.role == null) u.role = "user";
            u.createdAt = JsonUtil.longVal(m, "createdAt", System.currentTimeMillis());
            return u;
        }
    }

    public static final class Booking {
        public String bookingId;
        public String userId;
        public String locationId;
        public String locationName;
        public String slotId;
        public String slotName;
        public String vehicleType;
        public String customerName;
        public String phone;
        public String vehicleNumber;
        public String date;
        public String time;
        public int durationHours;
        public long startEpochMin;
        public long endEpochMin;
        public double hourlyRate;
        public double totalFee;
        public String status; // confirmed, cancelled
        public String qrPayload;
        public long createdAt;
        public Long cancelledAt;
        public String cancelledBy;

        public Map<String, Object> toMap() {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("bookingId", bookingId);
            m.put("userId", userId);
            m.put("locationId", locationId);
            m.put("locationName", locationName);
            m.put("slotId", slotId);
            m.put("slotName", slotName);
            m.put("vehicleType", vehicleType);
            m.put("customerName", customerName);
            m.put("phone", phone);
            m.put("vehicleNumber", vehicleNumber);
            m.put("date", date);
            m.put("time", time);
            m.put("durationHours", durationHours);
            m.put("startEpochMin", startEpochMin);
            m.put("endEpochMin", endEpochMin);
            m.put("hourlyRate", hourlyRate);
            m.put("totalFee", totalFee);
            m.put("status", status);
            m.put("qrPayload", qrPayload);
            m.put("createdAt", createdAt);
            m.put("cancelledAt", cancelledAt);
            m.put("cancelledBy", cancelledBy);
            return m;
        }

        public static Booking fromMap(Map<String, Object> m) {
            Booking b = new Booking();
            b.bookingId = JsonUtil.str(m, "bookingId");
            b.userId = JsonUtil.str(m, "userId");
            b.locationId = JsonUtil.str(m, "locationId");
            b.locationName = JsonUtil.str(m, "locationName");
            b.slotId = JsonUtil.str(m, "slotId");
            b.slotName = JsonUtil.str(m, "slotName");
            b.vehicleType = JsonUtil.str(m, "vehicleType");
            b.customerName = JsonUtil.str(m, "customerName");
            b.phone = JsonUtil.str(m, "phone");
            b.vehicleNumber = JsonUtil.str(m, "vehicleNumber");
            b.date = JsonUtil.str(m, "date");
            b.time = JsonUtil.str(m, "time");
            b.durationHours = JsonUtil.intVal(m, "durationHours", 2);
            b.startEpochMin = JsonUtil.longVal(m, "startEpochMin", 0L);
            b.endEpochMin = JsonUtil.longVal(m, "endEpochMin", 0L);
            b.hourlyRate = JsonUtil.doubleVal(m, "hourlyRate", 50.0);
            b.totalFee = JsonUtil.doubleVal(m, "totalFee", 100.0);
            b.status = JsonUtil.str(m, "status");
            if (b.status == null) b.status = "confirmed";
            b.qrPayload = JsonUtil.str(m, "qrPayload");
            b.createdAt = JsonUtil.longVal(m, "createdAt", System.currentTimeMillis());
            Object cAt = m.get("cancelledAt");
            b.cancelledAt = (cAt instanceof Number) ? ((Number) cAt).longValue() : null;
            b.cancelledBy = JsonUtil.str(m, "cancelledBy");
            return b;
        }
    }

    public static final class Session {
        public String token;
        public String userId;
        public String role;
        public long createdAt;
        public long expiresAt;

        public Map<String, Object> toMap() {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("token", token);
            m.put("userId", userId);
            m.put("role", role);
            m.put("createdAt", createdAt);
            m.put("expiresAt", expiresAt);
            return m;
        }

        public static Session fromMap(Map<String, Object> m) {
            Session s = new Session();
            s.token = JsonUtil.str(m, "token");
            s.userId = JsonUtil.str(m, "userId");
            s.role = JsonUtil.str(m, "role");
            s.createdAt = JsonUtil.longVal(m, "createdAt", 0L);
            s.expiresAt = JsonUtil.longVal(m, "expiresAt", 0L);
            return s;
        }
    }
}
