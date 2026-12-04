import com.sun.net.httpserver.Headers;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;
import com.sun.net.httpserver.HttpServer;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.*;
import java.util.concurrent.Executors;

/**
 * ParkEase Backend HTTP API & Static File Server (Java 25).
 */
public final class ParkEaseServer {

    private static final int MAX_BODY_BYTES = 65536;
    private static final Set<String> PUBLIC_STATIC_FILES = new HashSet<>(Arrays.asList(
            "index.html", "style.css", "app.js", "qrcode.js"
    ));

    private final Path webRoot;
    private final Database db;
    private final HttpServer server;
    private final java.util.concurrent.ExecutorService executor;

    public ParkEaseServer(int port, Path webRoot, Path dataRoot) throws IOException {
        this.webRoot = webRoot.toAbsolutePath().normalize();
        this.db = new Database(dataRoot.toAbsolutePath().normalize());
        this.server = HttpServer.create(new InetSocketAddress("127.0.0.1", port), 0);
        this.executor = Executors.newFixedThreadPool(16);
        this.server.setExecutor(this.executor);
        this.server.createContext("/api/", new ApiHandler());
        this.server.createContext("/", new StaticHandler());
    }

    public void start() {
        server.start();
    }

    public void stop(int delaySeconds) {
        server.stop(delaySeconds);
        executor.shutdownNow();
    }

    public int getPort() {
        return server.getAddress().getPort();
    }

    public static void main(String[] args) throws Exception {
        int port = 5000;
        String envPort = System.getenv("PORT");
        if (envPort != null && !envPort.isEmpty()) {
            port = Integer.parseInt(envPort);
        }
        Path webRoot = Paths.get(".").toAbsolutePath().normalize();
        Path dataRoot = webRoot.resolve("data");

        for (int i = 0; i < args.length; i++) {
            if ("--port".equals(args[i]) && i + 1 < args.length) {
                port = Integer.parseInt(args[++i]);
            } else if ("--root".equals(args[i]) && i + 1 < args.length) {
                webRoot = Paths.get(args[++i]).toAbsolutePath().normalize();
            } else if ("--data".equals(args[i]) && i + 1 < args.length) {
                dataRoot = Paths.get(args[++i]).toAbsolutePath().normalize();
            }
        }

        ParkEaseServer app = new ParkEaseServer(port, webRoot, dataRoot);
        app.start();
        System.out.println("ParkEase Server running at http://localhost:" + app.getPort() + "/");
        System.out.println("Serving web root: " + webRoot);
        System.out.println("Persistent database directory: " + dataRoot);
    }

    private final class StaticHandler implements HttpHandler {
        @Override
        public void handle(HttpExchange ex) throws IOException {
            if (!"GET".equalsIgnoreCase(ex.getRequestMethod()) && !"HEAD".equalsIgnoreCase(ex.getRequestMethod())) {
                sendJson(ex, 405, mapOf("error", "Method not allowed", "code", "METHOD_NOT_ALLOWED"));
                return;
            }
            String reqPath = ex.getRequestURI().getPath();
            if (reqPath == null || "/".equals(reqPath)) {
                reqPath = "/index.html";
            }
            String rel = reqPath.startsWith("/") ? reqPath.substring(1) : reqPath;
            if (!PUBLIC_STATIC_FILES.contains(rel)) {
                sendText(ex, 404, "404 Not Found");
                return;
            }
            Path target = webRoot.resolve(rel).normalize();
            if (!target.startsWith(webRoot) || !Files.isRegularFile(target)) {
                sendText(ex, 404, "404 Not Found");
                return;
            }

            byte[] bytes = Files.readAllBytes(target);
            Headers headers = ex.getResponseHeaders();
            headers.set("Content-Type", contentTypeFor(rel));
            addSecurityHeaders(headers);
            headers.set("Cache-Control", "no-cache");

            if ("HEAD".equalsIgnoreCase(ex.getRequestMethod())) {
                ex.sendResponseHeaders(200, -1);
            } else {
                ex.sendResponseHeaders(200, bytes.length);
                try (OutputStream os = ex.getResponseBody()) {
                    os.write(bytes);
                }
            }
        }
    }

    private final class ApiHandler implements HttpHandler {
        @Override
        public void handle(HttpExchange ex) throws IOException {
            Headers respHeaders = ex.getResponseHeaders();
            addSecurityHeaders(respHeaders);
            respHeaders.set("Cache-Control", "no-store");

            String method = ex.getRequestMethod().toUpperCase(Locale.ROOT);
            if ("OPTIONS".equals(method)) {
                respHeaders.set("Allow", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
                ex.sendResponseHeaders(204, -1);
                return;
            }

            String path = ex.getRequestURI().getPath();
            Map<String, String> query = parseQuery(ex.getRequestURI().getRawQuery());
            String token = extractBearerToken(ex.getRequestHeaders());

            try {
                // Health
                if ("GET".equals(method) && "/api/health".equals(path)) {
                    sendJson(ex, 200, mapOf("status", "ok", "service", "ParkEase API", "timestamp", System.currentTimeMillis()));
                    return;
                }

                // Locations
                if ("GET".equals(method) && "/api/locations".equals(path)) {
                    sendJson(ex, 200, mapOf("locations", db.getLocationsWithStats()));
                    return;
                }

                // Availability / Slots
                if ("GET".equals(method) && "/api/slots".equals(path)) {
                    String locationId = query.getOrDefault("locationId", "all");
                    String date = query.get("date");
                    String time = query.get("time");
                    String status = query.getOrDefault("status", "all");
                    int duration = 2;
                    if (query.containsKey("durationHours")) {
                        try { duration = Integer.parseInt(query.get("durationHours")); }
                        catch (NumberFormatException e) { throw new Database.ApiException(400, "INVALID_DURATION", "Duration must be an integer."); }
                    }
                    sendJson(ex, 200, db.queryAvailability(locationId, date, time, duration, status));
                    return;
                }

                // Auth: Register
                if ("POST".equals(method) && "/api/auth/register".equals(path)) {
                    Map<String, Object> body = readJsonBody(ex);
                    Map<String, Object> res = db.registerUser(
                            JsonUtil.str(body, "name"),
                            JsonUtil.str(body, "email"),
                            JsonUtil.str(body, "phone"),
                            JsonUtil.str(body, "defaultVehicle"),
                            JsonUtil.str(body, "password")
                    );
                    sendJson(ex, 201, res);
                    return;
                }

                // Auth: Login
                if ("POST".equals(method) && "/api/auth/login".equals(path)) {
                    Map<String, Object> body = readJsonBody(ex);
                    Map<String, Object> res = db.login(
                            JsonUtil.str(body, "email"),
                            JsonUtil.str(body, "password"),
                            false
                    );
                    sendJson(ex, 200, res);
                    return;
                }

                // Auth: Logout
                if ("POST".equals(method) && "/api/auth/logout".equals(path)) {
                    db.logout(token);
                    sendJson(ex, 200, mapOf("message", "Signed out successfully."));
                    return;
                }

                // Auth: Current user
                if ("GET".equals(method) && "/api/auth/me".equals(path)) {
                    Models.User u = db.requireAuth(token);
                    sendJson(ex, 200, mapOf("user", u.toPublicMap()));
                    return;
                }

                // Auth: Update profile
                if ("PUT".equals(method) && "/api/auth/profile".equals(path)) {
                    Map<String, Object> body = readJsonBody(ex);
                    Map<String, Object> updated = db.updateProfile(
                            token,
                            JsonUtil.str(body, "name"),
                            JsonUtil.str(body, "phone"),
                            JsonUtil.str(body, "defaultVehicle")
                    );
                    sendJson(ex, 200, mapOf("user", updated));
                    return;
                }

                // Bookings: My Bookings
                if ("GET".equals(method) && "/api/bookings/my".equals(path)) {
                    sendJson(ex, 200, mapOf("bookings", db.getUserBookings(token)));
                    return;
                }

                // Bookings: Lookup
                if ("GET".equals(method) && "/api/bookings/lookup".equals(path)) {
                    sendJson(ex, 200, mapOf("bookings", db.lookupBookings(query.get("q"), token)));
                    return;
                }

                // Bookings: Create
                if ("POST".equals(method) && "/api/bookings".equals(path)) {
                    Map<String, Object> body = readJsonBody(ex);
                    int duration = JsonUtil.intVal(body, "durationHours", -1);
                    Map<String, Object> booking = db.createBooking(
                            token,
                            JsonUtil.str(body, "slotId"),
                            JsonUtil.str(body, "name"),
                            JsonUtil.str(body, "phone"),
                            JsonUtil.str(body, "vehicleNumber"),
                            JsonUtil.str(body, "date"),
                            JsonUtil.str(body, "time"),
                            duration
                    );
                    sendJson(ex, 201, mapOf("booking", booking));
                    return;
                }

                // Bookings: Cancel
                if ("POST".equals(method) && path.startsWith("/api/bookings/") && path.endsWith("/cancel")) {
                    String bookingId = extractMiddleSegment(path, "/api/bookings/", "/cancel");
                    Map<String, Object> body = readJsonBodyOptional(ex);
                    Map<String, Object> cancelled = db.cancelBooking(bookingId, token, JsonUtil.str(body, "phone"));
                    sendJson(ex, 200, mapOf("booking", cancelled));
                    return;
                }

                // Admin: Login
                if ("POST".equals(method) && "/api/admin/login".equals(path)) {
                    Map<String, Object> body = readJsonBody(ex);
                    Map<String, Object> res = db.login(
                            JsonUtil.str(body, "email"),
                            JsonUtil.str(body, "password"),
                            true
                    );
                    sendJson(ex, 200, res);
                    return;
                }

                // Admin: Dashboard
                if ("GET".equals(method) && "/api/admin/dashboard".equals(path)) {
                    sendJson(ex, 200, db.getAdminDashboard(token));
                    return;
                }

                // Admin: Add Location
                if ("POST".equals(method) && "/api/admin/locations".equals(path)) {
                    Map<String, Object> body = readJsonBody(ex);
                    Map<String, Object> loc = db.addLocation(
                            token,
                            JsonUtil.str(body, "name"),
                            JsonUtil.str(body, "address"),
                            JsonUtil.str(body, "city"),
                            JsonUtil.doubleVal(body, "baseRate", -1),
                            JsonUtil.str(body, "openHours")
                    );
                    sendJson(ex, 201, mapOf("location", loc));
                    return;
                }

                // Admin: Add Slot
                if ("POST".equals(method) && "/api/admin/slots".equals(path)) {
                    Map<String, Object> body = readJsonBody(ex);
                    Map<String, Object> slot = db.addSlot(
                            token,
                            JsonUtil.str(body, "locationId"),
                            JsonUtil.str(body, "name"),
                            JsonUtil.str(body, "type"),
                            JsonUtil.str(body, "status"),
                            JsonUtil.nullableDouble(body, "hourlyRateOverride")
                    );
                    sendJson(ex, 201, mapOf("slot", slot));
                    return;
                }

                // Admin: Update Slot Status
                if ("PATCH".equals(method) && path.startsWith("/api/admin/slots/")) {
                    String slotId = path.substring("/api/admin/slots/".length());
                    Map<String, Object> body = readJsonBody(ex);
                    Map<String, Object> slot = db.updateSlotStatus(token, slotId, JsonUtil.str(body, "status"));
                    sendJson(ex, 200, mapOf("slot", slot));
                    return;
                }

                // Admin: Delete Slot
                if ("DELETE".equals(method) && path.startsWith("/api/admin/slots/")) {
                    String slotId = path.substring("/api/admin/slots/".length());
                    db.deleteSlot(token, slotId);
                    sendJson(ex, 200, mapOf("message", "Slot deleted successfully."));
                    return;
                }

                // Admin: Cancel Booking
                if ("POST".equals(method) && path.startsWith("/api/admin/bookings/") && path.endsWith("/cancel")) {
                    String bookingId = extractMiddleSegment(path, "/api/admin/bookings/", "/cancel");
                    Map<String, Object> cancelled = db.cancelBooking(bookingId, token, null);
                    sendJson(ex, 200, mapOf("booking", cancelled));
                    return;
                }

                sendJson(ex, 404, mapOf("error", "API endpoint not found.", "code", "NOT_FOUND"));
            } catch (Database.ApiException apiEx) {
                sendJson(ex, apiEx.statusCode, mapOf("error", apiEx.getMessage(), "code", apiEx.code));
            } catch (IllegalArgumentException argEx) {
                sendJson(ex, 400, mapOf("error", argEx.getMessage(), "code", "BAD_REQUEST"));
            } catch (Exception e) {
                e.printStackTrace();
                sendJson(ex, 500, mapOf("error", "Internal server error occurred.", "code", "INTERNAL_ERROR"));
            }
        }
    }

    private static String extractMiddleSegment(String path, String prefix, String suffix) {
        if (path.length() <= prefix.length() + suffix.length()) return "";
        return path.substring(prefix.length(), path.length() - suffix.length());
    }

    private static String extractBearerToken(Headers headers) {
        String auth = headers.getFirst("Authorization");
        if (auth != null && auth.startsWith("Bearer ")) {
            return auth.substring(7).trim();
        }
        return null;
    }

    private static Map<String, Object> readJsonBody(HttpExchange ex) throws IOException {
        String raw = readBodyString(ex);
        if (raw.trim().isEmpty()) {
            throw new IllegalArgumentException("Request body cannot be empty.");
        }
        return JsonUtil.parseObject(raw);
    }

    private static Map<String, Object> readJsonBodyOptional(HttpExchange ex) throws IOException {
        String raw = readBodyString(ex);
        if (raw.trim().isEmpty()) return new LinkedHashMap<>();
        return JsonUtil.parseObject(raw);
    }

    private static String readBodyString(HttpExchange ex) throws IOException {
        try (InputStream is = ex.getRequestBody(); ByteArrayOutputStream baos = new ByteArrayOutputStream()) {
            byte[] buf = new byte[4096];
            int total = 0;
            int n;
            while ((n = is.read(buf)) != -1) {
                total += n;
                if (total > MAX_BODY_BYTES) {
                    throw new Database.ApiException(413, "PAYLOAD_TOO_LARGE", "Request body exceeds maximum allowed size.");
                }
                baos.write(buf, 0, n);
            }
            return new String(baos.toByteArray(), StandardCharsets.UTF_8);
        }
    }

    private static Map<String, String> parseQuery(String rawQuery) {
        Map<String, String> map = new LinkedHashMap<>();
        if (rawQuery == null || rawQuery.isEmpty()) return map;
        for (String pair : rawQuery.split("&")) {
            int eq = pair.indexOf('=');
            if (eq > 0) {
                String k = urlDecode(pair.substring(0, eq));
                String v = urlDecode(pair.substring(eq + 1));
                map.put(k, v);
            } else if (!pair.isEmpty()) {
                map.put(urlDecode(pair), "");
            }
        }
        return map;
    }

    private static String urlDecode(String s) {
        try {
            return URLDecoder.decode(s, "UTF-8");
        } catch (Exception e) {
            return s;
        }
    }

    private static void sendJson(HttpExchange ex, int status, Object payload) throws IOException {
        byte[] bytes = JsonUtil.toJson(payload).getBytes(StandardCharsets.UTF_8);
        Headers headers = ex.getResponseHeaders();
        headers.set("Content-Type", "application/json; charset=utf-8");
        ex.sendResponseHeaders(status, bytes.length);
        try (OutputStream os = ex.getResponseBody()) {
            os.write(bytes);
        }
    }

    private static void sendText(HttpExchange ex, int status, String msg) throws IOException {
        byte[] bytes = msg.getBytes(StandardCharsets.UTF_8);
        ex.getResponseHeaders().set("Content-Type", "text/plain; charset=utf-8");
        ex.sendResponseHeaders(status, bytes.length);
        try (OutputStream os = ex.getResponseBody()) {
            os.write(bytes);
        }
    }

    private static void addSecurityHeaders(Headers h) {
        h.set("X-Content-Type-Options", "nosniff");
        h.set("X-Frame-Options", "DENY");
        h.set("Referrer-Policy", "strict-origin-when-cross-origin");
    }

    private static String contentTypeFor(String name) {
        if (name.endsWith(".html")) return "text/html; charset=utf-8";
        if (name.endsWith(".css")) return "text/css; charset=utf-8";
        if (name.endsWith(".js")) return "application/javascript; charset=utf-8";
        if (name.endsWith(".json")) return "application/json; charset=utf-8";
        return "application/octet-stream";
    }

    private static Map<String, Object> mapOf(Object... kv) {
        Map<String, Object> m = new LinkedHashMap<>();
        for (int i = 0; i + 1 < kv.length; i += 2) {
            m.put(String.valueOf(kv[i]), kv[i + 1]);
        }
        return m;
    }
}
