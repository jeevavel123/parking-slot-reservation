import java.io.*;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.*;

/**
 * End-to-end integration test suite for ParkEase backend APIs, validation,
 * overlap prevention, fee calculation, cancellation history, auth, and persistence.
 */
public final class ParkEaseTest {

    private static int passed = 0;

    public static void main(String[] args) throws Exception {
        Path tempData = Files.createTempDirectory("parkease_test_db_");
        Path webRoot = Paths.get(".").toAbsolutePath().normalize();

        ParkEaseServer server = new ParkEaseServer(0, webRoot, tempData);
        server.start();
        String baseUrl = "http://127.0.0.1:" + server.getPort();

        try {
            // 1. Health & Static serving
            HttpResp health = req(baseUrl + "/api/health", "GET", null, null);
            assertEq(200, health.status, "GET /api/health returns 200");
            assertTrue(health.body.contains("\"status\":\"ok\""), "Health JSON status ok");

            HttpResp html = req(baseUrl + "/index.html", "GET", null, null);
            assertEq(200, html.status, "GET /index.html returns 200");
            assertTrue(html.body.contains("ParkEase"), "HTML contains ParkEase");

            HttpResp secretBlocked = req(baseUrl + "/backend/src/Database.java", "GET", null, null);
            assertEq(404, secretBlocked.status, "Non-public backend files are not served");

            // 2. Multiple locations
            HttpResp locsResp = req(baseUrl + "/api/locations", "GET", null, null);
            assertEq(200, locsResp.status, "GET /api/locations returns 200");
            Map<String, Object> locsMap = JsonUtil.parseObject(locsResp.body);
            @SuppressWarnings("unchecked")
            List<Object> locs = (List<Object>) locsMap.get("locations");
            assertTrue(locs.size() >= 3, "At least 3 parking locations seeded");

            // 3. Date/time availability query
            String futureDate = LocalDate.now().plusDays(3).format(DateTimeFormatter.ISO_LOCAL_DATE);
            HttpResp slotsResp = req(baseUrl + "/api/slots?locationId=loc-downtown&date=" + futureDate + "&time=10:00&durationHours=3", "GET", null, null);
            assertEq(200, slotsResp.status, "GET /api/slots returns 200");
            Map<String, Object> slotsJson = JsonUtil.parseObject(slotsResp.body);
            @SuppressWarnings("unchecked")
            List<Object> slotList = (List<Object>) slotsJson.get("slots");
            assertTrue(slotList.size() >= 8, "Downtown has seeded slots");

            // 4. User registration, duplicate check, login, and profile
            String uniqueEmail = "tester_" + System.currentTimeMillis() + "@example.com";
            HttpResp regResp = req(baseUrl + "/api/auth/register", "POST", null,
                    "{\"name\":\"Priya Sharma\",\"email\":\"" + uniqueEmail + "\",\"phone\":\"9876543211\",\"defaultVehicle\":\"KA-01-MJ-4321\",\"password\":\"Secret123\"}");
            assertEq(201, regResp.status, "User registration succeeds");
            Map<String, Object> regJson = JsonUtil.parseObject(regResp.body);
            String userToken = JsonUtil.str(regJson, "token");
            assertTrue(userToken != null && !userToken.isEmpty(), "Registration returns session token");

            HttpResp dupReg = req(baseUrl + "/api/auth/register", "POST", null,
                    "{\"name\":\"Priya Dup\",\"email\":\"" + uniqueEmail + "\",\"phone\":\"9876543211\",\"password\":\"Secret123\"}");
            assertEq(409, dupReg.status, "Duplicate email rejected with 409");

            HttpResp badLogin = req(baseUrl + "/api/auth/login", "POST", null,
                    "{\"email\":\"" + uniqueEmail + "\",\"password\":\"WrongPass\"}");
            assertEq(401, badLogin.status, "Invalid password returns 401");

            HttpResp meResp = req(baseUrl + "/api/auth/me", "GET", userToken, null);
            assertEq(200, meResp.status, "GET /api/auth/me authenticated");

            // 5. Validation & Security checks
            String pastDate = LocalDate.now().minusDays(1).format(DateTimeFormatter.ISO_LOCAL_DATE);
            HttpResp pastBook = req(baseUrl + "/api/bookings", "POST", userToken,
                    "{\"slotId\":\"slot-dt-1\",\"name\":\"Priya\",\"phone\":\"9876543211\",\"vehicleNumber\":\"KA-01-MJ-4321\",\"date\":\"" + pastDate + "\",\"time\":\"10:00\",\"durationHours\":2}");
            assertEq(400, pastBook.status, "Past date rejected with 400");

            HttpResp xssBook = req(baseUrl + "/api/bookings", "POST", userToken,
                    "{\"slotId\":\"slot-dt-1\",\"name\":\"<script>alert(1)</script>\",\"phone\":\"9876543211\",\"vehicleNumber\":\"KA-01-MJ-4321\",\"date\":\"" + futureDate + "\",\"time\":\"10:00\",\"durationHours\":2}");
            assertEq(400, xssBook.status, "XSS payload in customer name rejected with 400");

            // 6. Create booking & Fee calculation (Downtown base=50, slot-dt-3 is EV -> 50 * 1.4 = 70/hr * 3h = 210)
            HttpResp book1 = req(baseUrl + "/api/bookings", "POST", userToken,
                    "{\"slotId\":\"slot-dt-3\",\"name\":\"Priya Sharma\",\"phone\":\"9876543211\",\"vehicleNumber\":\"KA-01-MJ-4321\",\"date\":\"" + futureDate + "\",\"time\":\"10:00\",\"durationHours\":3}");
            assertEq(201, book1.status, "Valid EV booking succeeds (201)");
            @SuppressWarnings("unchecked")
            Map<String, Object> b1Obj = (Map<String, Object>) JsonUtil.parseObject(book1.body).get("booking");
            String b1Id = JsonUtil.str(b1Obj, "bookingId");
            assertTrue(b1Id != null && b1Id.startsWith("PRK-"), "Booking ID formatted properly");
            assertEq(210, JsonUtil.intVal(b1Obj, "totalFee", 0), "Server calculates fee accurately (70 * 3 = 210)");

            // 7. Overlap prevention (11:00 - 13:00 overlaps 10:00 - 13:00)
            HttpResp overlapBook = req(baseUrl + "/api/bookings", "POST", userToken,
                    "{\"slotId\":\"slot-dt-3\",\"name\":\"Other Driver\",\"phone\":\"9000000001\",\"vehicleNumber\":\"MH-01-XX-0001\",\"date\":\"" + futureDate + "\",\"time\":\"11:00\",\"durationHours\":2}");
            assertEq(409, overlapBook.status, "Overlapping reservation blocked with 409 Conflict");

            // Non-overlapping window on the SAME slot (13:00 - 15:00) MUST succeed
            HttpResp nonOverlapBook = req(baseUrl + "/api/bookings", "POST", userToken,
                    "{\"slotId\":\"slot-dt-3\",\"name\":\"Next Driver\",\"phone\":\"9000000002\",\"vehicleNumber\":\"MH-01-XX-0002\",\"date\":\"" + futureDate + "\",\"time\":\"13:00\",\"durationHours\":2}");
            assertEq(201, nonOverlapBook.status, "Non-overlapping time window on same slot succeeds (201)");
            @SuppressWarnings("unchecked")
            Map<String, Object> b2Obj = (Map<String, Object>) JsonUtil.parseObject(nonOverlapBook.body).get("booking");
            String b2Id = JsonUtil.str(b2Obj, "bookingId");
            assertTrue(!b1Id.equals(b2Id), "Booking IDs are unique");

            // 8. Time-based availability check reflects conflict during 10:30-12:30
            HttpResp checkBusy = req(baseUrl + "/api/slots?locationId=loc-downtown&date=" + futureDate + "&time=10:30&durationHours=2", "GET", null, null);
            assertTrue(checkBusy.body.contains("\"id\":\"slot-dt-3\"") && checkBusy.body.contains("\"effectiveStatus\":\"booked\""),
                    "slot-dt-3 shows booked during overlapping window");

            // 9. Cancel booking & verify history is preserved AND slot becomes free again
            HttpResp cancelResp = req(baseUrl + "/api/bookings/" + b1Id + "/cancel", "POST", userToken, "{}");
            assertEq(200, cancelResp.status, "Owner can cancel booking");

            HttpResp myBookings = req(baseUrl + "/api/bookings/my", "GET", userToken, null);
            assertTrue(myBookings.body.contains(b1Id) && myBookings.body.contains("\"status\":\"cancelled\""),
                    "Cancelled booking preserved in user history");

            HttpResp rebookFreed = req(baseUrl + "/api/bookings", "POST", userToken,
                    "{\"slotId\":\"slot-dt-3\",\"name\":\"Priya Rebook\",\"phone\":\"9876543211\",\"vehicleNumber\":\"KA-01-MJ-4321\",\"date\":\"" + futureDate + "\",\"time\":\"10:00\",\"durationHours\":3}");
            assertEq(201, rebookFreed.status, "Freed slot window can be booked again after cancellation");

            // 10. Secure Admin Auth & Admin CRUD
            HttpResp unauthAdmin = req(baseUrl + "/api/admin/dashboard", "GET", userToken, null);
            assertEq(403, unauthAdmin.status, "Normal user forbidden from admin dashboard (403)");

            HttpResp adminLogin = req(baseUrl + "/api/admin/login", "POST", null,
                    "{\"email\":\"admin@parkease.com\",\"password\":\"Admin@123\"}");
            assertEq(200, adminLogin.status, "Admin login succeeds");
            String adminToken = JsonUtil.str(JsonUtil.parseObject(adminLogin.body), "token");

            HttpResp addLoc = req(baseUrl + "/api/admin/locations", "POST", adminToken,
                    "{\"name\":\"Metro North Plaza\",\"city\":\"Chennai\",\"address\":\"Anna Salai 100\",\"baseRate\":60}");
            assertEq(201, addLoc.status, "Admin can add new location");
            @SuppressWarnings("unchecked")
            String newLocId = JsonUtil.str((Map<String, Object>) JsonUtil.parseObject(addLoc.body).get("location"), "id");

            HttpResp addSlot = req(baseUrl + "/api/admin/slots", "POST", adminToken,
                    "{\"locationId\":\"" + newLocId + "\",\"name\":\"MN-01\",\"type\":\"SUV\",\"status\":\"available\"}");
            assertEq(201, addSlot.status, "Admin can add slot to new location");
            @SuppressWarnings("unchecked")
            String newSlotId = JsonUtil.str((Map<String, Object>) JsonUtil.parseObject(addSlot.body).get("slot"), "id");

            HttpResp patchSlot = req(baseUrl + "/api/admin/slots/" + newSlotId, "PATCH", adminToken, "{\"status\":\"maintenance\"}");
            assertEq(200, patchSlot.status, "Admin can toggle slot to maintenance");

            HttpResp adminDash = req(baseUrl + "/api/admin/dashboard", "GET", adminToken, null);
            assertEq(200, adminDash.status, "Admin dashboard returns analytics and full history");
            assertTrue(adminDash.body.contains("\"cancelledBookings\":1") && adminDash.body.contains(b1Id),
                    "Admin dashboard preserves cancelled booking history and analytics");

            HttpResp blockDelete = req(baseUrl + "/api/admin/slots/slot-dt-3", "DELETE", adminToken, null);
            assertEq(409, blockDelete.status, "Admin cannot delete slot with active confirmed bookings (409)");

            HttpResp delSlot = req(baseUrl + "/api/admin/slots/" + newSlotId, "DELETE", adminToken, null);
            assertEq(200, delSlot.status, "Admin can delete unused slot");

            // 11. Persistence across server restart
            server.stop(0);
            ParkEaseServer restarted = new ParkEaseServer(0, webRoot, tempData);
            restarted.start();
            String restartedUrl = "http://127.0.0.1:" + restarted.getPort();
            try {
                HttpResp lookupAfterRestart = req(restartedUrl + "/api/bookings/lookup?q=" + b2Id, "GET", null, null);
                assertEq(200, lookupAfterRestart.status, "Lookup works after server restart");
                assertTrue(lookupAfterRestart.body.contains(b2Id), "Booking persisted permanently across restart");

                HttpResp locsAfterRestart = req(restartedUrl + "/api/locations", "GET", null, null);
                assertTrue(locsAfterRestart.body.contains("Metro North Plaza"), "Admin-added location persisted across restart");
            } finally {
                restarted.stop(0);
            }

            System.out.println("\nALL TESTS PASSED (" + passed + " assertions verified)!");
        } finally {
            server.stop(0);
            HTTP.close();
            deleteRecursive(tempData);
        }
    }

    private static void assertEq(int expected, int actual, String label) {
        if (expected != actual) {
            throw new AssertionError("FAIL [" + label + "]: expected " + expected + " but got " + actual);
        }
        passed++;
        System.out.println("PASS: " + label);
    }

    private static void assertTrue(boolean cond, String label) {
        if (!cond) {
            throw new AssertionError("FAIL [" + label + "]");
        }
        passed++;
        System.out.println("PASS: " + label);
    }

    private static final class HttpResp {
        final int status;
        final String body;
        HttpResp(int status, String body) { this.status = status; this.body = body; }
    }

    private static final HttpClient HTTP = HttpClient.newHttpClient();

    private static HttpResp req(String urlStr, String method, String token, String jsonBody) throws IOException, InterruptedException {
        HttpRequest.Builder builder = HttpRequest.newBuilder()
                .uri(URI.create(urlStr));
        if (token != null) {
            builder.header("Authorization", "Bearer " + token);
        }
        HttpRequest.BodyPublisher publisher = (jsonBody != null)
                ? HttpRequest.BodyPublishers.ofString(jsonBody, StandardCharsets.UTF_8)
                : HttpRequest.BodyPublishers.noBody();
        if (jsonBody != null) {
            builder.header("Content-Type", "application/json");
        }
        builder.method(method, publisher);
        HttpResponse<String> resp = HTTP.send(builder.build(), HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        return new HttpResp(resp.statusCode(), resp.body());
    }

    private static void deleteRecursive(Path path) throws IOException {
        if (!Files.exists(path)) return;
        Files.walk(path)
                .sorted(Comparator.reverseOrder())
                .forEach(p -> {
                    try { Files.deleteIfExists(p); } catch (IOException ignored) {}
                });
    }
}
