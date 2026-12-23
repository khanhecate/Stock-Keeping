package com.inventory.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.inventory.api.ApiClient;
import com.inventory.api.ApiException;
import com.inventory.offline.Branding;
import com.inventory.offline.Sync;
import com.inventory.util.IconView;
import com.inventory.util.Stock;
import com.inventory.util.Ui;
import com.inventory.view.Banner;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;
import java.util.stream.Collectors;
import javafx.application.Platform;
import javafx.fxml.FXML;
import javafx.scene.control.Button;
import javafx.scene.control.ComboBox;
import javafx.scene.control.DatePicker;
import javafx.scene.control.Label;
import javafx.scene.control.RadioButton;
import javafx.scene.control.TextField;
import javafx.scene.control.Tooltip;
import javafx.scene.layout.VBox;
import com.inventory.view.SuggestField;

/** Barang keluar: pengiriman ke pelanggan atau gudang sendiri, bisa berisi banyak barang. */
public class TransactionOutboundController extends TransactionPage {

    @FXML private DatePicker dpDate;
    @FXML private TextField txtNumber;
    @FXML private ComboBox<Choice> cbOrigin, cbLocation;
    @FXML private RadioButton rbCustomer, rbLocation;
    @FXML private SuggestField<JsonNode> txtCustomer, txtDestination;
    @FXML private VBox boxCustomer, boxLocation;
    @FXML private Label lblOriginAddress, errDate, errCustomer, errLocation, errOrigin;

    @FXML private Label lblFormTitle;
    @FXML private Banner reviseBanner;

    private Integer usualOrigin;
    private List<JsonNode> destinations = new ArrayList<>(); // terbaru dulu
    private JsonNode assets, locations;
    private String suggested = ""; // nomor yang diisikan aplikasi; selama tidak diubah, nomor pastinya diberikan server
    private String checked = "";   // nomor terakhir yang sudah diperiksa
    private JsonNode revised;      // surat yang sedang direvisi
    private List<Consumer<Boolean>> waiting; // tidak null = nomor sedang diperiksa

    @FXML
    public void initialize() {
        Ui.setupDate(dpDate, d -> !d.isBefore(firstDate()));
        dpDate.valueProperty().addListener((o, a, b) -> {
            Ui.fieldError(dpDate, errDate, null);
            suggestNumber();
        });
        txtNumber.focusedProperty().addListener((o, a, focused) -> { if (!focused) checkNumber(ready -> { }); });
        txtNumber.setOnAction(e -> checkNumber(ready -> { }));
        cbOrigin.valueProperty().addListener((o, a, b) -> {
            Ui.fieldError(cbOrigin, errOrigin, null);
            Ui.fieldError(cbLocation, errLocation, null);
            showOriginAddress();
            itemRows.setPlace(b == null ? null : b.id(), b == null ? null : b.name());
        });
        cbLocation.valueProperty().addListener((o, a, b) -> {
            Ui.fieldError(cbLocation, errLocation, null);
            if (rbLocation.isSelected() && b != null) txtDestination.setText(b.address() == null ? "" : b.address());
        });
        rbLocation.selectedProperty().addListener((o, a, toLocation) -> {
            txtDestination.clearChoice();
            if (toLocation && cbLocation.getValue() != null && cbLocation.getValue().address() != null) txtDestination.setText(cbLocation.getValue().address());
            showTarget();
        });

        txtCustomer.textProperty().addListener((o, a, b) -> Ui.fieldError(txtCustomer, errCustomer, null));
        txtCustomer.configure(false, () -> unique("customer_name"), d -> d.path("customer_name").asText(), d -> "", d -> "");
        txtCustomer.setOnChoose(d -> {
            if (d == null || !trimmed(txtDestination).isEmpty()) return;
            // Alamat terakhir pelanggan ini
            destinations.stream().filter(x -> sameCustomer(x) && x.path("destination").isTextual()).findFirst()
                    .ifPresent(x -> txtDestination.setText(x.path("destination").asText()));
        });
        // Alamat milik pelanggan yang sedang diisi tampil paling atas
        txtDestination.configure(false, () -> rbLocation.isSelected() ? List.of() : unique("destination").stream()
                        .sorted((x, y) -> Boolean.compare(sameCustomer(y), sameCustomer(x))).collect(Collectors.toList()),
                d -> d.path("destination").asText(), d -> d.path("customer_name").asText(""), d -> "");

        column(colDate, t -> dateCell(t, "outbound_date"));
        column(colNumber, t -> lines(numberText(t, "delivery_number", Branding.get().autoDelivery()),
                t.head.path("revision").asInt() > 0 ? "Revisi " + t.head.path("revision").asInt() + " oleh " + t.text("revised_by") : ""));
        column(colParty, t -> {
            String to = !t.text("customer_name").isBlank() ? t.text("customer_name") : !t.text("location_name").isBlank() ? t.text("location_name") : t.text("destination");
            VBox box = (VBox) lines(to, t.text("destination"));
            if (!t.text("origin_location_name").isBlank()) box.getChildren().add(line("Dari " + t.text("origin_location_name"), "cell-sub"));
            return box;
        });
        column(colAction, t -> {
            if (t.queued != null) return actions(t); // Surat Jalan dibuat server, jadi menunggu terkirim
            Button pdf = new Button(null, new IconView("printer", 16, "#334155"));
            pdf.getStyleClass().add("btn-icon");
            pdf.setTooltip(new Tooltip("Buka Surat Jalan (PDF)"));
            pdf.setAccessibleText("Buka Surat Jalan");
            pdf.setOnAction(e -> openDeliveryNote(t.head.path("outbound_id").asLong(), t.text("delivery_number"), pdf));
            return actions(t, pdf);
        });
        setup();
    }

    @Override protected String type() { return "outbound"; }
    @Override protected String endpoint() { return "/outbounds"; }
    @Override protected String noun() { return "barang keluar"; }
    @Override protected String idKey() { return "outbound_id"; }
    @Override protected String noteKey() { return "purpose"; }

    /** Catatan lama tanpa batch digabung lewat nomor surat jalan dan pelanggan, sama dengan Web. */
    @Override protected String groupKey(JsonNode r) {
        if (r.path("batch_id").isNumber()) return "b" + r.path("batch_id").asLong();
        String number = r.path("delivery_number").asText(""), customer = r.path("customer_name").asText("");
        if (r.path("delivery_number").isTextual() && r.path("customer_name").isTextual() && !number.isEmpty() && !customer.isEmpty()) {
            return ("n" + number + "|" + customer).toLowerCase();
        }
        return "o" + r.path("outbound_id").asLong();
    }

    @Override protected String searchText(Transaction t) {
        return String.join(" ", t.text("delivery_number"), t.text("customer_name"), t.text("location_name"), t.text("origin_location_name"), t.text("destination"), Ui.longDate(t.text("outbound_date")));
    }

    @Override protected List<String> choicePaths() { return List.of("/assets", "/outbounds/destinations", "/locations"); }

    @Override protected void fillChoices(Sync.Snapshot data) {
        destinations = toList(data.get("/outbounds/destinations"));
        assets = data.get("/assets");
        locations = data.get("/locations");
        cbOrigin.getItems().setAll(Choice.list(data.get("/locations"), "location_id", null));
        cbLocation.getItems().setAll(cbOrigin.getItems());
        usualOrigin = Stock.busiest(data.get("/assets"), data.get("/locations"));
    }

    @Override protected Map<String, Object> displayHead() {
        boolean toLocation = rbLocation.isSelected();
        Map<String, Object> d = new LinkedHashMap<>();
        d.put("outbound_date", dpDate.getValue().toString());
        d.put("delivery_number", ownNumber());
        if (toLocation) d.put("location_name", cbLocation.getValue().name());
        else d.put("customer_name", trimmed(txtCustomer));
        d.put("origin_location_name", cbOrigin.getValue().name());
        d.put("destination", trimmed(txtDestination));
        return d;
    }

    @Override protected void clearFields() {
        revised = null;
        suggested = checked = "";
        txtNumber.clear();
        dpDate.setValue(Ui.today());
        suggestNumber();
        showRevision();
        txtNumber.setPromptText(Branding.get().autoDelivery() ? "Kosongkan untuk nomor otomatis" : "Contoh: SJ-2026-041");
        Choice.select(cbOrigin, usualOrigin);
        cbLocation.getSelectionModel().clearSelection();
        rbCustomer.setSelected(true);
        txtCustomer.clearChoice();
        txtDestination.clearChoice();
        Ui.fieldError(dpDate, errDate, null);
        Ui.fieldError(txtCustomer, errCustomer, null);
        Ui.fieldError(cbLocation, errLocation, null);
        Ui.fieldError(cbOrigin, errOrigin, null);
        showTarget();
        showOriginAddress();
    }

    // ================= NOMOR DAN REVISI =================

    /** Nomor yang diketik pengguna; kosong bila memakai nomor otomatis. */
    private String ownNumber() { return trimmed(txtNumber).equals(suggested) ? "" : trimmed(txtNumber); }

    /** Tanggal paling awal yang boleh dipilih: hari ini, atau tanggal asli surat yang direvisi. */
    private LocalDate firstDate() {
        if (revised == null) return Ui.today();
        LocalDate original = LocalDate.parse(revised.path("outbound_date").asText().substring(0, 10));
        return original.isBefore(Ui.today()) ? original : Ui.today();
    }

    /** Isikan nomor berikutnya menurut tanggal, kecuali pengguna sudah mengetik nomor sendiri. Offline: dikosongkan. */
    private void suggestNumber() {
        LocalDate date = dpDate.getValue();
        if (date == null || !ownNumber().isEmpty() || !ApiClient.isOnline()) return;
        ApiClient.run(() -> ApiClient.get("/outbounds/next-number?date=" + date), res -> {
            if (!ownNumber().isEmpty() || !date.equals(dpDate.getValue())) return;
            suggested = res.path("data").path("number").asText("").replace("null", "");
            txtNumber.setText(suggested);
        }, e -> { }); // nomor tetap dibuat server saat disimpan
    }

    /** Periksa nomor yang diketik. Hasilnya false bila pengguna perlu melihat dulu keadaan yang baru berubah. */
    private void checkNumber(Consumer<Boolean> then) {
        if (waiting != null) {
            waiting.add(then);
            return;
        }
        String number = trimmed(txtNumber);
        if (number.equalsIgnoreCase(checked)) {
            then.accept(true);
            return;
        }
        if (ownNumber().isEmpty()) {
            then.accept(numberChecked(number, null));
            return;
        }
        waiting = new ArrayList<>(List.of(then));
        ApiClient.run(() -> ApiClient.get("/outbounds/by-number?number=" + URLEncoder.encode(number, StandardCharsets.UTF_8)), res -> {
            JsonNode found = res.path("data");
            answer(number.equals(trimmed(txtNumber)) && numberChecked(number, found.isObject() ? found : null));
        }, e -> {
            // Offline atau server lama: nomornya diperiksa server saat transaksinya diterima
            boolean unknown = revised == null && e.getStatus() != 400;
            if (!unknown) formBanner.error(e.getMessage());
            answer(unknown);
        });
    }

    private void answer(boolean ready) {
        List<Consumer<Boolean>> list = waiting;
        waiting = null;
        list.forEach(c -> c.accept(ready));
    }

    private boolean numberChecked(String number, JsonNode found) {
        checked = number;
        JsonNode before = revised;
        if (found == null && before == null) return true;
        if (found != null && before != null && found.path("outbound_id").equals(before.path("outbound_id")) && found.path("revision").equals(before.path("revision"))) return true;
        boolean blank = trimmed(txtCustomer).isEmpty() && cbLocation.getValue() == null && itemRows.isBlank();
        revised = found;
        if (found == null && dpDate.getValue() != null && dpDate.getValue().isBefore(Ui.today())) dpDate.setValue(Ui.today());
        if (found != null && blank) loadRevised();
        else itemRows.refreshStock(itemChoices(assets));
        showRevision();
        return false;
    }

    /** Isi formulir dengan surat yang direvisi. */
    private void loadRevised() {
        boolean toLocation = revised.path("location_id").isNumber() && !revised.path("customer_name").isTextual();
        dpDate.setValue(LocalDate.parse(revised.path("outbound_date").asText().substring(0, 10)));
        if (revised.path("origin_location_id").isNumber()) Choice.select(cbOrigin, revised.path("origin_location_id").asInt());
        (toLocation ? rbLocation : rbCustomer).setSelected(true);
        Choice.select(cbLocation, toLocation ? revised.path("location_id").asInt() : null);
        txtCustomer.clearChoice();
        txtDestination.clearChoice();
        txtCustomer.setText(revised.path("customer_name").isTextual() ? revised.path("customer_name").asText() : "");
        txtDestination.setText(revised.path("destination").isTextual() ? revised.path("destination").asText() : "");
        showTarget();
        itemRows.load(itemChoices(assets), revised.path("items"), noteKey());
    }

    private void showRevision() {
        lblFormTitle.setText(revised == null ? "Catat Barang Keluar" : "Revisi Surat Jalan");
        setSaveText(revised == null ? "Simpan Barang Keluar" : "Simpan Revisi");
        if (revised == null) {
            reviseBanner.hide();
            return;
        }
        reviseBanner.warn("Nomor " + revised.path("delivery_number").asText() + " sudah ada: " + target() + ", " + Ui.longDate(revised.path("outbound_date").asText()) + ", "
                + revised.path("items").size() + " barang. Menyimpan akan mengganti isi surat itu dan menyesuaikan stoknya.", "Muat isi surat ini", this::loadRevised);
    }

    /** Saat merevisi, barang di surat lama dianggap sudah kembali ke asalnya. */
    @Override protected List<JsonNode> itemChoices(JsonNode source) {
        assets = source;
        JsonNode copy = source.deepCopy();
        if (revised != null) {
            for (JsonNode i : revised.path("items")) {
                for (JsonNode a : copy) {
                    if (a.path("asset_id").asInt() != i.path("asset_id").asInt()) continue;
                    int amount = i.path("quantity").asInt();
                    boolean placed = i.path("origin_location_id").isNumber();
                    move((ObjectNode) a, placed ? i.path("origin_location_id").asInt() : a.path("location_id").asInt(), amount);
                    if (placed && i.path("location_id").isNumber()) move((ObjectNode) a, i.path("location_id").asInt(), -amount);
                }
            }
        }
        return toList(copy);
    }

    private void move(ObjectNode asset, int locationId, int change) {
        asset.put("quantity", asset.path("quantity").asInt() + change);
        ArrayNode stocks = asset.withArray("stocks");
        for (JsonNode s : stocks) {
            if (s.path("location_id").asInt() != locationId) continue;
            ((ObjectNode) s).put("quantity", s.path("quantity").asInt() + change);
            return;
        }
        String name = "-";
        for (JsonNode l : locations) if (l.path("location_id").asInt() == locationId) name = l.path("name").asText();
        stocks.addObject().put("location_id", locationId).put("name", name).put("quantity", change);
    }

    @FXML
    @Override protected void handleSave() {
        btnSave.setDisable(true);
        checkNumber(ready -> {
            btnSave.setDisable(false);
            if (!ready) formScroll.setVvalue(0); // baru menjadi revisi (atau batal), biar terlihat dulu
            else if (revised == null || confirmRevision()) super.handleSave();
        });
    }

    /** Nomor bisa selesai diperiksa tepat sebelum tombol ditekan, jadi penggantian selalu ditanyakan. */
    private boolean confirmRevision() {
        StringBuilder items = new StringBuilder();
        for (JsonNode i : revised.path("items")) {
            items.append("\n- ").append(i.path("asset_name").asText()).append(": ").append(i.path("quantity").asInt()).append(" ").append(i.path("unit").asText("pcs"));
        }
        return Ui.confirmRisky("Ganti isi surat jalan " + revised.path("delivery_number").asText() + "?",
                "Isi sekarang: " + target() + ", " + Ui.longDate(revised.path("outbound_date").asText()) + items
                + "\n\nIsi itu diganti dengan isi formulir ini, dan stoknya disesuaikan.", "Ganti Isi");
    }

    private String target() {
        return revised.path("customer_name").isTextual() ? revised.path("customer_name").asText() : revised.path("location_name").asText("-");
    }

    /** Revisi langsung ke server, tidak lewat antrean: isinya bisa sudah berubah saat antrean terkirim. */
    @Override protected Sync.Saved submit(Map<String, Object> payload, List<Map<String, Object>> display) throws ApiException {
        try {
            if (!payload.containsKey("revise")) return super.submit(payload, display);
            ApiClient.ping();
            JsonNode res = ApiClient.post("/outbounds", payload);
            return new Sync.Saved(false, res.path("id").asLong(), res.path("message").asText());
        } catch (ApiException e) {
            Platform.runLater(() -> checked = ""); // nomornya bisa baru saja dipakai atau diubah orang lain
            throw e;
        }
    }

    private void showTarget() {
        Ui.show(boxCustomer, rbCustomer.isSelected());
        Ui.show(boxLocation, rbLocation.isSelected());
    }

    private void showOriginAddress() {
        Choice from = cbOrigin.getValue();
        lblOriginAddress.setText(from == null ? ""
                : from.address() != null && !from.address().isBlank() ? from.address() : "Alamat lokasi ini belum diisi. Lengkapi di Web, menu Lokasi Penyimpanan.");
    }

    private boolean sameCustomer(JsonNode d) { return d.path("customer_name").asText("").equalsIgnoreCase(trimmed(txtCustomer)); }

    private List<JsonNode> unique(String key) {
        Map<String, JsonNode> seen = new LinkedHashMap<>();
        for (JsonNode d : destinations) {
            if (d.path(key).isTextual() && !d.path(key).asText().isBlank()) seen.putIfAbsent(d.path(key).asText().toLowerCase(), d);
        }
        return new ArrayList<>(seen.values());
    }

    @Override protected boolean validateFields() {
        boolean toLocation = rbLocation.isSelected();
        Choice from = cbOrigin.getValue(), to = cbLocation.getValue();
        String date = dpDate.getValue() == null ? "Isi tanggal keluar, contoh 23/12/2026."
                : dpDate.getValue().isBefore(firstDate()) ? "Tanggal keluar tidak boleh mundur." : null;
        String customer = !toLocation && trimmed(txtCustomer).isEmpty() ? "Isi nama pelanggan." : null;
        String location = !toLocation ? null : to == null ? "Pilih gudang tujuan."
                : from != null && to.id().equals(from.id()) ? "Gudang asal dan tujuan tidak boleh sama." : null;
        Ui.fieldError(dpDate, errDate, date);
        Ui.fieldError(txtCustomer, errCustomer, customer);
        Ui.fieldError(cbLocation, errLocation, location);
        Ui.fieldError(cbOrigin, errOrigin, from == null ? "Pilih asal barangnya." : null);
        return from != null && date == null && customer == null && location == null;
    }

    @Override protected Map<String, Object> payload() {
        boolean toLocation = rbLocation.isSelected();
        Map<String, Object> p = new LinkedHashMap<>();
        p.put("outbound_date", dpDate.getValue().toString());
        p.put("delivery_number", ownNumber());
        if (revised != null) p.put("revise", Map.of("outbound_id", revised.path("outbound_id").asLong(), "revision", revised.path("revision").asInt()));
        p.put("origin_location_id", cbOrigin.getValue().id());
        p.put("send_to", toLocation ? "location" : "customer");
        p.put("customer_name", toLocation ? null : trimmed(txtCustomer));
        p.put("location_id", toLocation ? cbLocation.getValue().id() : null);
        p.put("destination", trimmed(txtDestination));
        return p;
    }

    @Override protected void saved(Sync.Saved result) {
        if (result.queued()) listBanner.info(result.message() + " Surat Jalan bisa dibuka setelah terkirim.");
        else listBanner.success(result.message(), "Buka Surat Jalan", () -> openDeliveryNote(result.id(), String.valueOf(result.id()), null));
    }

    private void openDeliveryNote(long id, String name, Button source) {
        if (source != null) source.setDisable(true);
        ApiClient.run(() -> {
            byte[] pdf = ApiClient.download("/reports/pdf?type=delivery&outbound_id=" + id);
            Path file = Files.createTempFile("surat-jalan-" + (name.isBlank() ? id : name.replaceAll("[^\\w-]+", "-")) + "-", ".pdf");
            Files.write(file, pdf);
            file.toFile().deleteOnExit();
            return file;
        }, file -> {
            if (source != null) source.setDisable(false);
            Ui.open(file.toFile());
        }, e -> {
            if (source != null) source.setDisable(false);
            listBanner.error("Surat Jalan belum bisa dibuka. " + e.getMessage());
        });
    }
}
