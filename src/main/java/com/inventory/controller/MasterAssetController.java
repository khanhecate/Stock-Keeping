package com.inventory.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.inventory.api.ApiClient;
import com.inventory.dao.CategoryDAO;
import com.inventory.dao.SupplierDAO;
import com.inventory.model.Asset;
import com.inventory.model.Category;
import com.inventory.model.Supplier;
import com.inventory.util.Stock;
import com.inventory.util.Ui;
import javafx.collections.FXCollections;
import javafx.fxml.FXML;
import javafx.scene.control.*;
import javafx.scene.control.cell.PropertyValueFactory;
import java.util.List;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.Callable;
import java.util.stream.Collectors;
import com.inventory.dao.StatusDAO;
import com.inventory.model.Status;

public class MasterAssetController {

    @FXML private TextField txtBarcode, txtName, txtSearch, txtQty, txtUnit;
    @FXML private TextArea txtSpec;
    @FXML private ComboBox<Category> cbCategory; 
    @FXML private ComboBox<Supplier> cbSupplier; 
    @FXML private ComboBox<String> cbStatus;
    @FXML private ComboBox<Choice> cbPlace;
    @FXML private Label lblPlaces;
    
    @FXML private Button btnSave, btnUpdate, btnDelete, btnGenerate;
    
    @FXML private TableView<Asset> tableAsset;
    @FXML private TableColumn<Asset, String> colBarcode, colName, colCategory, colSupplier, colStatus, colSpec, colQty, colPlaces;

    private List<Asset> all = new ArrayList<>();
    private CategoryDAO catDao = new CategoryDAO();
    private SupplierDAO supDao = new SupplierDAO();
    private int selectedId = 0;
    private static final String NEW_PLACE = "Stok awal disimpan di sini. Kosong berarti di kantor.";

    @FXML
    public void initialize() {
        if (tableAsset != null) {
            tableAsset.setColumnResizePolicy(TableView.CONSTRAINED_RESIZE_POLICY);
        }

        // --- 1. SETUP KOLOM TABEL ---
        colBarcode.setCellValueFactory(new PropertyValueFactory<>("barcodeCode"));
        colName.setCellValueFactory(new PropertyValueFactory<>("name"));
        colCategory.setCellValueFactory(new PropertyValueFactory<>("categoryName"));
        colSupplier.setCellValueFactory(new PropertyValueFactory<>("supplierName"));
        colStatus.setCellValueFactory(new PropertyValueFactory<>("status"));
        colQty.setCellValueFactory(new PropertyValueFactory<>("stock"));
        colPlaces.setCellValueFactory(new PropertyValueFactory<>("places"));
        colSpec.setCellValueFactory(new PropertyValueFactory<>("specification"));

        // --- 2. SETUP COMBOBOX STATUS ---
        loadStatuses();
        lblPlaces.setText(NEW_PLACE);

        // --- 3. LOAD DATA MASTER ---
        loadCategories();
        loadSuppliers();
        loadData();

        // --- 4. EVENT LISTENER TABEL ---
        tableAsset.getSelectionModel().selectedItemProperty().addListener((obs, oldVal, newVal) -> {
            if (newVal != null) {
                selectedId = newVal.getId();
                txtBarcode.setText(newVal.getBarcodeCode());
                txtName.setText(newVal.getName());
                txtSpec.setText(newVal.getSpecification());
                cbStatus.setValue(newVal.getStatus());
                // Stok hanya berubah lewat transaksi dan opname, jadi di sini cukup ditampilkan
                txtQty.setText(String.valueOf(newVal.getQuantity()));
                txtQty.setDisable(true);
                txtUnit.setText(newVal.getUnit());
                txtUnit.setDisable(false);
                Choice.select(cbPlace, newVal.getLocationId());
                String stocks = Stock.elsewhere(newVal.getSource(), null);
                lblPlaces.setText((stocks.isEmpty() ? "Stok kosong." : "Stok: " + stocks + ".") + " Ubah lewat Barang Masuk, Barang Keluar, atau Stock Opname.");
                
                cbCategory.setValue(null);
                for (Category cat : cbCategory.getItems()) {
                    if (cat.getCategoryId() == newVal.getCategoryId()) {
                        cbCategory.setValue(cat);
                        break;
                    }
                }
                
                cbSupplier.setValue(null);
                for (Supplier sup : cbSupplier.getItems()) {
                    if (sup.getId() == newVal.getSupplierId()) {
                        cbSupplier.setValue(sup);
                        break;
                    }
                }
                
                txtBarcode.setDisable(true); 
                btnGenerate.setDisable(true);
                btnSave.setDisable(true);
                btnUpdate.setDisable(false);
                btnDelete.setDisable(false);
            }
        });

        // --- 5. EVENT LISTENER SEARCH ---
        if (txtSearch != null) {
            txtSearch.textProperty().addListener((obs, oldVal, newVal) -> applyFilter());
        }
    }

    private void loadCategories() {
        List<Category> categories = catDao.getAll();
        cbCategory.setItems(FXCollections.observableArrayList(categories));
        
        // Custom cell renderer  kategori
        cbCategory.setCellFactory(lv -> new ListCell<Category>() {
            @Override protected void updateItem(Category item, boolean empty) {
                super.updateItem(item, empty);
                setText(empty || item == null ? "" : item.getName());
            }
        });
        cbCategory.setButtonCell(new ListCell<Category>() {
            @Override protected void updateItem(Category item, boolean empty) {
                super.updateItem(item, empty);
                setText(empty || item == null ? "" : item.getName());
            }
        });
        
        cbCategory.getSelectionModel().selectedItemProperty().addListener((obs, oldVal, newVal) -> {
            if (newVal != null && selectedId == 0) { // saat mengubah barang, isiannya jangan ditimpa
                if ("ASET".equalsIgnoreCase(newVal.getType())) {
                    txtQty.setText("1");
                    txtQty.setDisable(true);
                    txtUnit.setText("pcs");
                    txtUnit.setDisable(true);
                    btnGenerate.setDisable(false);
                    txtBarcode.setDisable(false);
                } else if ("ATK".equalsIgnoreCase(newVal.getType())) {
                    txtQty.clear();
                    txtQty.setDisable(false);
                    txtUnit.clear();
                    txtUnit.setDisable(false);
                    txtBarcode.clear();
                    txtBarcode.setDisable(true);
                    btnGenerate.setDisable(true);
                }
            }
        });
    }

    private void loadSuppliers() {
        List<Supplier> suppliers = supDao.getAll();
        cbSupplier.setItems(FXCollections.observableArrayList(suppliers));
        
        // Custom cell renderer  supplier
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

    private void loadData() {
        if (all.isEmpty()) tableAsset.setPlaceholder(new Label("Memuat barang..."));
        ApiClient.run(() -> {
            ApiClient.ping();
            return List.of(ApiClient.get("/assets").path("data"), ApiClient.get("/locations").path("data"));
        }, res -> {
            Choice chosen = cbPlace.getValue();
            cbPlace.getItems().setAll(Choice.list(res.get(1), "location_id", null));
            if (chosen != null) Choice.select(cbPlace, chosen.id());
            all = new ArrayList<>();
            for (JsonNode a : res.get(0)) all.add(Asset.from(a));
            applyFilter();
        }, e -> tableAsset.setPlaceholder(new Label("Data barang belum bisa dimuat. " + e.getMessage())));
    }

    private void applyFilter() {
        String q = txtSearch.getText() == null ? "" : txtSearch.getText().trim().toLowerCase();
        tableAsset.getItems().setAll(all.stream()
                .filter(a -> (a.getName() + " " + a.getBarcodeCode()).toLowerCase().contains(q)).collect(Collectors.toList()));
        tableAsset.setPlaceholder(new Label(q.isEmpty() ? "Belum ada barang." : "Tidak ada barang yang cocok."));
    }

    /** Kirim perubahan ke server Web, lalu tampilkan hasilnya. */
    private void send(Callable<JsonNode> work, String success) {
        ApiClient.run(() -> {
            ApiClient.ping(); // server tanpa database tidak menyimpan apa pun
            return work.call();
        }, res -> {
            handleClear();
            new Alert(Alert.AlertType.INFORMATION, success).showAndWait();
        }, e -> new Alert(Alert.AlertType.ERROR, e.getMessage()).showAndWait());
    }

    private Map<String, Object> payload() {
        Map<String, Object> p = new LinkedHashMap<>();
        p.put("barcode_code", txtBarcode.getText() == null ? "" : txtBarcode.getText().trim());
        p.put("name", txtName.getText().trim());
        p.put("category_id", cbCategory.getValue().getCategoryId());
        p.put("supplier_id", cbSupplier.getValue() == null ? null : cbSupplier.getValue().getId());
        p.put("location_id", cbPlace.getValue() == null ? null : cbPlace.getValue().id());
        p.put("status", cbStatus.getValue());
        p.put("specification", txtSpec.getText() == null ? "" : txtSpec.getText());
        p.put("unit", txtUnit.getText() == null || txtUnit.getText().isBlank() ? "pcs" : txtUnit.getText().trim());
        return p;
    }

    private void loadStatuses() {
        StatusDAO statusDao = new StatusDAO();
        List<String> statusNames = new ArrayList<>();
        for (Status st : statusDao.getAll()) {
            statusNames.add(st.getName());
        }
        cbStatus.setItems(FXCollections.observableArrayList(statusNames));
    }

    @FXML
    private void handleGenerateBarcode() {
        ApiClient.run(() -> ApiClient.get("/assets/next-code"), res -> txtBarcode.setText(res.path("code").asText()),
                e -> new Alert(Alert.AlertType.ERROR, e.getMessage()).showAndWait());
    }

    @FXML
    private void handleSave() {
        if (!validateInput()) return;
        Map<String, Object> p = payload();
        p.put("quantity", txtQty.getText().isBlank() ? "1" : txtQty.getText().trim());
        send(() -> ApiClient.post("/assets", p), "Data barang berhasil disimpan!");
    }

    @FXML
    private void handleUpdate() {
        if (selectedId == 0 || !validateInput()) return;
        int id = selectedId;
        Map<String, Object> p = payload();
        send(() -> ApiClient.put("/assets/" + id, p), "Data barang berhasil diperbarui!");
    }

    @FXML
    private void handleDelete() {
        if (selectedId == 0) return;
        int id = selectedId;
        if (!Ui.confirmRisky("Hapus barang ini?", txtName.getText(), "Hapus")) return;
        send(() -> ApiClient.delete("/assets/" + id), "Data barang berhasil dihapus!");
    }

    @FXML
    private void handleClear() {
        selectedId = 0;
        txtBarcode.clear(); 
        txtName.clear(); 
        txtSpec.clear();
        if(txtQty != null) { txtQty.clear(); txtQty.setDisable(true); }
        if(txtUnit != null) { txtUnit.clear(); txtUnit.setDisable(true); }
        if(txtSearch != null) txtSearch.clear();
        cbCategory.getSelectionModel().clearSelection();
        cbSupplier.getSelectionModel().clearSelection();
        cbStatus.getSelectionModel().clearSelection();
        cbPlace.setValue(null);
        lblPlaces.setText(NEW_PLACE);
        
        txtBarcode.setDisable(false);
        btnGenerate.setDisable(false);
        btnSave.setDisable(false);
        btnUpdate.setDisable(true);
        btnDelete.setDisable(true);
        tableAsset.getSelectionModel().clearSelection();
        loadData();
    }

    private boolean validateInput() {
        String errorMsg = "";
        if (cbCategory.getValue() == null) errorMsg += "- Kategori harus dipilih\n";
        if (cbCategory.getValue() != null && "ASET".equalsIgnoreCase(cbCategory.getValue().getType()) && (txtBarcode.getText() == null || txtBarcode.getText().trim().isEmpty())) {
            errorMsg += "- Barcode wajib diisi untuk ASET\n";
        }
        if (txtName.getText() == null || txtName.getText().trim().isEmpty()) errorMsg += "- Nama Barang wajib diisi\n";
        if (cbStatus.getValue() == null) errorMsg += "- Status Barang harus dipilih\n";
        
        if (!errorMsg.isEmpty()) {
            Alert alert = new Alert(Alert.AlertType.WARNING, "Silakan lengkapi data berikut:\n" + errorMsg);
            alert.showAndWait();
            return false;
        }
        return true;
    }
}