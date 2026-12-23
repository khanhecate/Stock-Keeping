package com.inventory.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.inventory.api.ApiClient;
import com.inventory.offline.Sync;
import com.inventory.util.IconView;
import com.inventory.util.Stock;
import com.inventory.util.Ui;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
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

    private Integer usualOrigin;
    private List<JsonNode> destinations = new ArrayList<>(); // terbaru dulu

    @FXML
    public void initialize() {
        Ui.setupDate(dpDate, d -> !d.isBefore(Ui.today()));
        dpDate.valueProperty().addListener((o, a, b) -> Ui.fieldError(dpDate, errDate, null));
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
        column(colNumber, t -> line(t.text("delivery_number"), "cell-main"));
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
        cbOrigin.getItems().setAll(Choice.list(data.get("/locations"), "location_id", null));
        cbLocation.getItems().setAll(cbOrigin.getItems());
        usualOrigin = Stock.busiest(data.get("/assets"), data.get("/locations"));
    }

    @Override protected Map<String, Object> displayHead() {
        boolean toLocation = rbLocation.isSelected();
        Map<String, Object> d = new LinkedHashMap<>();
        d.put("outbound_date", dpDate.getValue().toString());
        d.put("delivery_number", trimmed(txtNumber));
        if (toLocation) d.put("location_name", cbLocation.getValue().name());
        else d.put("customer_name", trimmed(txtCustomer));
        d.put("origin_location_name", cbOrigin.getValue().name());
        d.put("destination", trimmed(txtDestination));
        return d;
    }

    @Override protected void clearFields() {
        dpDate.setValue(Ui.today());
        txtNumber.clear();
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
                : dpDate.getValue().isBefore(Ui.today()) ? "Tanggal keluar tidak boleh mundur." : null;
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
        p.put("delivery_number", trimmed(txtNumber));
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
