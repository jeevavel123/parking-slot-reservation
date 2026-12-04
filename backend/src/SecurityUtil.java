import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.Base64;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * Cryptographic, ID generation, and input validation helpers.
 */
public final class SecurityUtil {

    private static final SecureRandom RANDOM = new SecureRandom();
    private static final String BOOKING_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
    private static final int PBKDF2_ITERATIONS = 65536;
    private static final int KEY_LENGTH_BITS = 256;

    private static final Pattern EMAIL_PATTERN = Pattern.compile("^[A-Za-z0-9+_.-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}$");
    private static final Pattern PHONE_PATTERN = Pattern.compile("^[0-9]{10,15}$");
    private static final Pattern VEHICLE_PATTERN = Pattern.compile("^[A-Z0-9][A-Z0-9 -]{2,14}[A-Z0-9]$");
    private static final Pattern NAME_PATTERN = Pattern.compile("^[\\p{L}0-9 .,'-]{2,60}$");
    private static final Pattern SLOT_NAME_PATTERN = Pattern.compile("^[A-Za-z0-9 _-]{2,32}$");

    private SecurityUtil() {}

    public static String generateSalt() {
        byte[] salt = new byte[16];
        RANDOM.nextBytes(salt);
        return Base64.getEncoder().encodeToString(salt);
    }

    public static String hashPassword(String password, String saltBase64) {
        try {
            byte[] salt = Base64.getDecoder().decode(saltBase64);
            PBEKeySpec spec = new PBEKeySpec(password.toCharArray(), salt, PBKDF2_ITERATIONS, KEY_LENGTH_BITS);
            SecretKeyFactory skf = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256");
            byte[] hash = skf.generateSecret(spec).getEncoded();
            return Base64.getEncoder().encodeToString(hash);
        } catch (Exception e) {
            throw new IllegalStateException("Password hashing failed", e);
        }
    }

    public static boolean verifyPassword(String password, String saltBase64, String expectedHashBase64) {
        if (password == null || saltBase64 == null || expectedHashBase64 == null) return false;
        String actualHash = hashPassword(password, saltBase64);
        return MessageDigest.isEqual(actualHash.getBytes(), expectedHashBase64.getBytes());
    }

    public static String generateSessionToken() {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    public static String generateId(String prefix) {
        byte[] bytes = new byte[6];
        RANDOM.nextBytes(bytes);
        StringBuilder sb = new StringBuilder(prefix).append('-');
        for (byte b : bytes) {
            sb.append(String.format("%02x", b));
        }
        return sb.toString();
    }

    /**
     * Generates a cryptographically random Booking ID (e.g. PRK-20261203-A7K9M2)
     * and guarantees uniqueness against the set of all known IDs.
     */
    public static String generateUniqueBookingId(Set<String> existingIds) {
        String datePart = LocalDate.now().format(DateTimeFormatter.BASIC_ISO_DATE);
        for (int attempt = 0; attempt < 50; attempt++) {
            StringBuilder suffix = new StringBuilder(6);
            for (int i = 0; i < 6; i++) {
                suffix.append(BOOKING_ALPHABET.charAt(RANDOM.nextInt(BOOKING_ALPHABET.length())));
            }
            String candidate = "PRK-" + datePart.substring(2) + "-" + suffix;
            if (!existingIds.contains(candidate)) {
                return candidate;
            }
        }
        throw new IllegalStateException("Unable to generate unique Booking ID");
    }

    public static String sanitizeText(String input) {
        if (input == null) return "";
        return input.replaceAll("[\\p{Cntrl}&&[^\r\n\t]]", "").trim();
    }

    public static String validateName(String name, String fieldLabel) {
        String clean = sanitizeText(name);
        if (!NAME_PATTERN.matcher(clean).matches()) {
            throw new IllegalArgumentException(fieldLabel + " must be 2-60 valid characters (no HTML or special symbols).");
        }
        return clean;
    }

    public static String validateSlotName(String name) {
        String clean = sanitizeText(name);
        if (!SLOT_NAME_PATTERN.matcher(clean).matches()) {
            throw new IllegalArgumentException("Slot name must be 2-32 alphanumeric characters, spaces, hyphens, or underscores.");
        }
        return clean;
    }

    public static String validateEmail(String email) {
        String clean = sanitizeText(email).toLowerCase();
        if (!EMAIL_PATTERN.matcher(clean).matches()) {
            throw new IllegalArgumentException("Please enter a valid email address.");
        }
        return clean;
    }

    public static String validatePhone(String phone) {
        String digits = sanitizeText(phone).replaceAll("[\\s()-]", "");
        if (digits.startsWith("+")) digits = digits.substring(1);
        if (!PHONE_PATTERN.matcher(digits).matches()) {
            throw new IllegalArgumentException("Phone number must contain 10 to 15 digits.");
        }
        return digits;
    }

    public static String validateVehicleNumber(String vehicle) {
        String clean = sanitizeText(vehicle).toUpperCase().replaceAll("\\s+", " ");
        if (!VEHICLE_PATTERN.matcher(clean).matches()) {
            throw new IllegalArgumentException("Vehicle number must be 4-16 alphanumeric characters (e.g. MH-12-AB-1234).");
        }
        return clean;
    }

    public static LocalDateTime parseBookingStart(String dateStr, String timeStr) {
        if (dateStr == null || timeStr == null) {
            throw new IllegalArgumentException("Date and time are required.");
        }
        try {
            LocalDate d = LocalDate.parse(dateStr.trim(), DateTimeFormatter.ISO_LOCAL_DATE);
            LocalTime t = LocalTime.parse(timeStr.trim(), DateTimeFormatter.ofPattern("HH:mm"));
            return LocalDateTime.of(d, t);
        } catch (DateTimeParseException e) {
            throw new IllegalArgumentException("Invalid date (YYYY-MM-DD) or time (HH:MM) format.");
        }
    }

    public static long toEpochMinutes(LocalDateTime dt) {
        return dt.atZone(ZoneId.systemDefault()).toEpochSecond() / 60L;
    }
}
