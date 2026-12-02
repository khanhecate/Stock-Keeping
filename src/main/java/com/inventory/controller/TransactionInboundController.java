package com.inventory.controller;

import com.inventory.dao.AssetDAO;
import com.inventory.dao.InboundDAO;
import com.inventory.dao.SupplierDAO;
import com.inventory.model.Asset;
import com.inventory.model.Inbound;
import com.inventory.model.Supplier;
import com.inventory.util.Session;
import java.time.LocalDate;
import java.util.List;
import javafx.collections.FXCollections;
import javafx.fxml.FXML;
import javafx.scene.control.*;
import javafx.scene.control.cell.PropertyValueFactory;

/** Barang masuk: mencatat penerimaan barang dari supplier dan menambah stok aset. */
public class TransactionInboundController {

    @FXML private TextField txtSelectedAsset, txtQty, txtDoc, txtNotes, txtSearch;
    @FXML private ComboBox<Supplier> cbSupplier;
    @FXML private DatePicker dpInboundDate;
    @FXML private Button btnSave;

    @FXML private TableView<Asset> tableAsset;
    @FXML private TableColumn<Asset, String> colBarcode, colName, colCategory, colStatus;
    @FXML private TableColumn<Asset, Integer> colQty;

    @FXML private TableView<Inbound> tableHistory;
    @FXML private TableColumn<Inbound, String> hBarcode, hName, hSupplier, hDate, hDoc, hBy;
    @FXML private TableColumn<Inbound, Integer> hQty;

    private final AssetDAO assetDao = new AssetDAO();
    private final SupplierDAO supplierDao = new SupplierDAO();
    private final InboundDAO inboundDao = new InboundDAO();

    private Asset selectedAsset = null;

    @FXML
    public void initialize() {
        tableAsset.setColumnResizePolicy(TableView.CONSTRAINED_RESIZE_POLICY);
        tableHistory.setColumnResizePolicy(TableView.CONSTRAINED_RESIZE_POLICY);

        colBarcode.setCellValueFactory(new PropertyValueFactory<>("barcodeCode"));
        colName.setCellValueFactory(new PropertyValueFactory<>("name"));
        colCategory.setCellValueFactory(new PropertyValueFactory<>("categoryName"));
        colQty.setCellValueFactory(new PropertyValueFactory<>("quantity"));
        colStatus.setCellValueFactory(new PropertyValueFactory<>("status"));

        hBarcode.setCellValueFactory(new PropertyValueFactory<>("barcodeCode"));
        hName.setCellValueFactory(new PropertyValueFactory<>("assetName"));
        hQty.setCellValueFactory(new PropertyValueFactory<>("quantity"));
        hSupplier.setCellValueFactory(new PropertyValueFactory<>("supplierName"));
        hDate.setCellValueFactory(new PropertyValueFactory<>("inboundDate"));
        hDoc.setCellValueFactory(new PropertyValueFactory<>("docNumber"));
        hBy.setCellValueFactory(new PropertyValueFactory<>("receivedBy"));

        loadSuppliers();
        loadAssets("");
        loadHistory();
        dpInboundDate.setValue(LocalDate.now());

        tableAsset.getSelectionModel().selectedItemProperty().addListener((obs, oldVal, newVal) -> {
            if (newVal != null) {
                selectedAsset = newVal;
                txtSelectedAsset.setText(newVal.getBarcodeCode() + " - " + newVal.getName() + " (stok: " + newVal.getQuantity() + ")");
                btnSave.setDisable(false);
            }
        });

        txtSearch.textProperty().addListener((obs, oldVal, newVal) -> loadAssets(newVal));
    }

    private void loadSuppliers() {
        List<Supplier> suppliers = supplierDao.getAll();
        cbSupplier.setItems(FXCollections.observableArrayList(suppliers));
        cbSupplier.setCellFactory(lv -> new ListCell<Supplier>() {
            @Override protected void updateItem(Supplier item, boolean empty) {
                super.updateItem(item, empty);
                setText(empty || item == null ? "" : item.getName());
            }
        });
        cbSupplier.setButtonCell(new ListCell<Supplier>() {
            @Override protected void updateItem(Supplier item, boolean empty) {
                super.updateItem(item, empty);
                setText(empty || item == null ? "" : item.getName());
            }
        });
    }

    private void loadAssets(String keyword) {
        tableAsset.getItems().setAll(assetDao.search(keyword == null ? "" : keyword));
    }

    private void loadHistory() {
        tableHistory.getItems().setAll(inboundDao.getAll());
    }

    @FXML
    private void handleSave() {
        String error = validate();
        if (error != null) {
            new Alert(Alert.AlertType.WARNING, "Silakan lengkapi data:\n" + error).showAndWait();
            return;
        }

        Inbound in = new Inbound();
        in.setAssetId(selectedAsset.getId());
        Supplier supplier = cbSupplier.getValue();
        in.setSupplierId(supplier == null ? null : supplier.getId());
        in.setQuantity(Integer.parseInt(txtQty.getText().trim()));
        in.setInboundDate(dpInboundDate.getValue().toString());
        in.setDocNumber(txtDoc.getText());
        in.setNotes(txtNotes.getText());
        in.setReceivedBy(Session.getUser() != null ? Session.getUser().getName() : null);

        if (inboundDao.insert(in)) {
            new Alert(Alert.AlertType.INFORMATION, "Penerimaan barang berhasil dicatat! Stok bertambah " + in.getQuantity() + ".").showAndWait();
            handleClear();
            loadHistory();
        } else {
            new Alert(Alert.AlertType.ERROR, "Gagal mencatat Barang Masuk.").showAndWait();
        }
    }

    @FXML
    private void handleClear() {
        selectedAsset = null;
        txtSelectedAsset.clear();
        txtQty.clear();
        txtDoc.clear();
        txtNotes.clear();
        txtSearch.clear();
        cbSupplier.getSelectionModel().clearSelection();
        dpInboundDate.setValue(LocalDate.now());
        btnSave.setDisable(true);
        tableAsset.getSelectionModel().clearSelection();
        loadAssets("");
    }

    /** Aturan sama dengan versi Web. Mengembalikan teks kesalahan, atau null jika valid. */
    private String validate() {
        StringBuilder err = new StringBuilder();
        if (selectedAsset == null) err.append("- Pilih barang dari tabel\n");
        if (dpInboundDate.getValue() == null) {
            err.append("- Isi Tanggal Penerimaan\n");
        } else if (dpInboundDate.getValue().isAfter(LocalDate.now())) {
            err.append("- Tanggal penerimaan tidak boleh di masa depan\n");
        }

        String qtyText = txtQty.getText() == null ? "" : txtQty.getText().trim();
        if (qtyText.isEmpty()) {
            err.append("- Isi Jumlah (Qty)\n");
        } else {
            try {
                if (Integer.parseInt(qtyText) < 1) err.append("- Jumlah (Qty) minimal 1\n");
            } catch (NumberFormatException e) {
                err.append("- Jumlah (Qty) harus berupa bilangan bulat\n");
            }
        }
        return err.length() == 0 ? null : err.toString();
    }
}
