package com.inventory.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.inventory.offline.Branding;
import com.inventory.offline.Sync;
import com.inventory.util.Session;
import com.inventory.util.Stock;
import com.inventory.util.Ui;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import javafx.fxml.FXML;
import javafx.scene.control.ComboBox;
import javafx.scene.control.DatePicker;
import javafx.scene.control.Label;
import javafx.scene.control.TableColumn;
import javafx.scene.control.TextField;

/** Barang masuk: penerimaan dari supplier, bisa berisi banyak barang. */
public class TransactionInboundController extends TransactionPage {

    @FXML private DatePicker dpDate;
    @FXML private TextField txtDoc;
    @FXML private ComboBox<Choice> cbSupplier, cbPlace;
    @FXML private Label errDate, errPlace;
    @FXML private TableColumn<Transaction, Transaction> colBy;

    private Integer usualPlace;

    @FXML
    public void initialize() {
        Ui.setupDate(dpDate, d -> !d.isAfter(Ui.today()));
        dpDate.valueProperty().addListener((o, a, b) -> Ui.fieldError(dpDate, errDate, null));
        cbPlace.valueProperty().addListener((o, a, b) -> {
            Ui.fieldError(cbPlace, errPlace, null);
            itemRows.setPlace(b == null ? null : b.id(), b == null ? null : b.name());
        });
        column(colDate, t -> dateCell(t, "inbound_date"));
        column(colNumber, t -> lines(numberText(t, "receipt_number", Branding.get().autoReceipt()), t.text("doc_number").isBlank() ? "" : "Dok: " + t.text("doc_number")));
        column(colParty, t -> lines(t.text("supplier_name"), t.text("location_name").isBlank() ? "" : "Disimpan di " + t.text("location_name")));
        column(colBy, t -> line(t.text("received_by"), "cell-main"));
        column(colAction, this::actions);
        setup();
    }

    @Override protected String type() { return "inbound"; }
    @Override protected String endpoint() { return "/inbounds"; }
    @Override protected String noun() { return "barang masuk"; }
    @Override protected String idKey() { return "inbound_id"; }
    @Override protected String noteKey() { return "notes"; }

    @Override protected String groupKey(JsonNode r) {
        return r.path("batch_id").isNumber() ? "b" + r.path("batch_id").asLong() : "i" + r.path("inbound_id").asLong();
    }

    @Override protected String searchText(Transaction t) {
        return t.text("receipt_number") + " " + t.text("doc_number") + " " + t.text("supplier_name") + " " + t.text("location_name") + " " + t.text("received_by") + " " + Ui.longDate(t.text("inbound_date"));
    }

    @Override protected List<String> choicePaths() { return List.of("/assets", "/suppliers", "/locations"); }

    @Override protected void fillChoices(Sync.Snapshot data) {
        cbSupplier.getItems().setAll(Choice.list(data.get("/suppliers"), "supplier_id", "Tanpa supplier"));
        cbPlace.getItems().setAll(Choice.list(data.get("/locations"), "location_id", null));
        usualPlace = Stock.busiest(data.get("/assets"), data.get("/locations"));
    }

    @Override protected Map<String, Object> displayHead() {
        Map<String, Object> d = new LinkedHashMap<>();
        d.put("inbound_date", dpDate.getValue().toString());
        d.put("doc_number", trimmed(txtDoc));
        d.put("supplier_name", cbSupplier.getValue() == null || cbSupplier.getValue().id() == null ? "" : cbSupplier.getValue().name());
        d.put("location_name", cbPlace.getValue().name());
        d.put("received_by", Session.getUser() == null ? "" : Session.getUser().getName());
        return d;
    }

    @Override protected void clearFields() {
        dpDate.setValue(Ui.today());
        txtDoc.clear();
        cbSupplier.getSelectionModel().selectFirst();
        Choice.select(cbPlace, usualPlace);
        Ui.fieldError(dpDate, errDate, null);
        Ui.fieldError(cbPlace, errPlace, null);
    }

    @Override protected boolean validateFields() {
        String error = dpDate.getValue() == null ? "Isi tanggal terima, contoh 23/12/2026."
                : dpDate.getValue().isAfter(Ui.today()) ? "Tanggal terima tidak boleh di masa depan." : null;
        Ui.fieldError(dpDate, errDate, error);
        Ui.fieldError(cbPlace, errPlace, cbPlace.getValue() == null ? "Pilih tempat menyimpannya." : null);
        return error == null && cbPlace.getValue() != null;
    }

    @Override protected Map<String, Object> payload() {
        Map<String, Object> p = new LinkedHashMap<>();
        p.put("inbound_date", dpDate.getValue().toString());
        p.put("doc_number", trimmed(txtDoc));
        p.put("supplier_id", cbSupplier.getValue() == null ? null : cbSupplier.getValue().id());
        p.put("location_id", cbPlace.getValue().id());
        return p;
    }
}
