package com.inventory.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.inventory.api.ApiClient;
import com.inventory.model.Asset;
import com.inventory.util.Stock;
import com.inventory.util.Ui;
import com.inventory.view.Banner;
import javafx.fxml.FXML;
import javafx.scene.control.*;
import javafx.scene.control.cell.PropertyValueFactory;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import javafx.stage.FileChooser;
import org.apache.poi.ss.usermodel.*;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import java.io.File;
import java.io.FileOutputStream;
import java.time.LocalDate;

public class StockOpnameController {

    @FXML
    private TextField txtSearch;
    @FXML
    private TableView<Asset> tableStock;
    @FXML
    private TableColumn<Asset, String> colBarcode, colName, colCategory, colQtySystem, colPlaces;

    @FXML
    private Label lblSelectedItem, lblQtySystem, lblDifference;
    @FXML
    private TextField txtQtyPhysical;
    @FXML
    private TextArea txtNotes;
    @FXML
    private ComboBox<Choice> cbPlace;
    @FXML
    private Button btnAdjust;
    @FXML
    private Banner banner;

    private List<Asset> all = new ArrayList<>();
    private Asset selectedAsset = null;
    private Integer usualPlace;

    @FXML
    public void initialize() {
        tableStock.setColumnResizePolicy(TableView.CONSTRAINED_RESIZE_POLICY_FLEX_LAST_COLUMN);

        colBarcode.setCellValueFactory(new PropertyValueFactory<>("barcodeCode"));
        colName.setCellValueFactory(new PropertyValueFactory<>("name"));
        colCategory.setCellValueFactory(new PropertyValueFactory<>("categoryName"));
        colQtySystem.setCellValueFactory(new PropertyValueFactory<>("stock"));
        colPlaces.setCellValueFactory(new PropertyValueFactory<>("places"));
        cbPlace.valueProperty().addListener((obs, old, place) -> showSystem());

        tableStock.getSelectionModel().selectedItemProperty().addListener((obs, old, asset) -> select(asset));
        txtSearch.textProperty().addListener((obs, old, text) -> applyFilter());
        txtQtyPhysical.textProperty().addListener((obs, old, text) -> {
            String digits = text.replaceAll("\\D", "");
            if (digits.length() > 9) digits = digits.substring(0, 9);
            if (!digits.equals(text)) txtQtyPhysical.setText(digits);
            else showDifference();
        });
        select(null);
        loadData();
    }

    /** Stok dibaca dari server Web, sama dengan sumber yang dikoreksi. */
    private void loadData() {
        if (all.isEmpty()) tableStock.setPlaceholder(new Label("Memuat stok..."));
        ApiClient.run(() -> {
            ApiClient.ping();
            return List.of(ApiClient.get("/stock-opname").path("data"), ApiClient.get("/locations").path("data"));
        }, res -> {
            JsonNode data = res.get(0);
            usualPlace = Stock.busiest(data, res.get(1));
            cbPlace.getItems().setAll(Choice.list(res.get(1), "location_id", null));
            all = new ArrayList<>();
            for (JsonNode r : data) all.add(Asset.from(r));
            applyFilter();
        }, e -> {
            tableStock.setPlaceholder(new Label("Stok belum bisa dimuat."));
            banner.error(e.getMessage() + " Stock Opname hanya bisa dipakai saat terhubung.", "Coba Lagi", () -> {
                banner.hide();
                loadData();
            });
        });
    }

    private void applyFilter() {
        String q = txtSearch.getText().trim().toLowerCase();
        tableStock.getItems().setAll(all.stream()
                .filter(a -> (a.getName() + " " + a.getBarcodeCode() + " " + a.getCategoryName()).toLowerCase().contains(q))
                .collect(Collectors.toList()));
        tableStock.setPlaceholder(new Label(q.isEmpty() ? "Belum ada barang." : "Tidak ada barang yang cocok."));
    }

    @FXML
    private void handleRefresh() {
        banner.hide();
        txtSearch.clear();
        loadData();
    }

    private void select(Asset asset) {
        selectedAsset = asset;
        lblSelectedItem.setText(asset == null ? "Pilih barang di tabel" : asset.getName());
        // Mulai dari tempat stok terbanyak barang ini
        JsonNode first = asset == null ? null : asset.getSource().path("stocks").path(0).path("location_id");
        Choice.select(cbPlace, asset == null ? null : first.isNumber() ? (Integer) first.asInt() : usualPlace);
        cbPlace.setDisable(asset == null);
        showSystem();
        txtQtyPhysical.clear();
        txtNotes.clear();
        txtQtyPhysical.setDisable(asset == null);
        txtNotes.setDisable(asset == null);
        showDifference();
    }

    /** Stok tercatat di lokasi yang dihitung. */
    private int system() { return Stock.at(selectedAsset.getSource(), cbPlace.getValue().id()); }

    private void showSystem() {
        boolean ready = selectedAsset != null && cbPlace.getValue() != null;
        lblQtySystem.setText(ready ? system() + " " + selectedAsset.getUnit() : "-");
        showDifference();
    }

    private void showDifference() {
        boolean ready = selectedAsset != null && cbPlace.getValue() != null && !txtQtyPhysical.getText().isBlank();
        btnAdjust.setDisable(!ready);
        lblDifference.getStyleClass().removeAll("diff-minus", "diff-plus");
        if (!ready) {
            lblDifference.setText("-");
            return;
        }
        int diff = Integer.parseInt(txtQtyPhysical.getText()) - system();
        lblDifference.setText(diff == 0 ? "Cocok" : (diff > 0 ? "+" : "") + diff + " " + selectedAsset.getUnit());
        if (diff != 0) lblDifference.getStyleClass().add(diff < 0 ? "diff-minus" : "diff-plus");
    }

    /** Hitungan yang cocok pun dicatat, supaya ada bukti barangnya sudah diperiksa. */
    @FXML
    private void handleAdjust() {
        if (selectedAsset == null || cbPlace.getValue() == null || txtQtyPhysical.getText().isBlank()) return;
        Asset asset = selectedAsset;
        Choice place = cbPlace.getValue();
        int system = system();
        int physical = Integer.parseInt(txtQtyPhysical.getText());
        String message = physical == system
                ? "Jumlah fisik di " + place.name() + " cocok dengan sistem (" + physical + " " + asset.getUnit() + ")."
                : "Stok di " + place.name() + " berubah dari " + system + " menjadi " + physical + " " + asset.getUnit() + ".";
        if (!Ui.confirm("Simpan hasil hitung " + asset.getName() + "?", message, "Simpan")) return;

        Map<String, Object> body = new HashMap<>();
        body.put("asset_id", asset.getId());
        body.put("location_id", place.id());
        body.put("physical_qty", physical);
        body.put("notes", txtNotes.getText() == null ? "" : txtNotes.getText().trim());
        banner.hide();
        btnAdjust.setDisable(true);
        tableStock.setDisable(true);
        ApiClient.run(() -> {
            ApiClient.ping(); // server tanpa database tidak menyimpan hasil hitung
            return ApiClient.post("/stock-opname/adjust", body);
        }, res -> {
            tableStock.setDisable(false);
            tableStock.getSelectionModel().clearSelection();
            select(null);
            banner.success("Hasil hitung " + asset.getName() + " di " + place.name() + " tersimpan.");
            loadData();
        }, e -> {
            tableStock.setDisable(false);
            btnAdjust.setDisable(false);
            // Mengirim ulang jumlah fisik yang sama tidak menggandakan stok
            banner.error(e.getMessage() + " Isian belum hilang, silakan simpan lagi.");
        });
    }

    @FXML
    private void handlePrintReport() {
        if (tableStock.getItems().isEmpty()) {
            Alert alert = new Alert(Alert.AlertType.WARNING, "Tidak ada data untuk dicetak!");
            alert.showAndWait();
            return;
        }

        try {
            java.io.InputStream reportStream = getClass().getResourceAsStream("/reports/ReportStockOpname.jrxml");
            if (reportStream == null) {
                throw new Exception("File template laporan tidak ditemukan di /reports/ReportStockOpname.jrxml!");
            }
            net.sf.jasperreports.engine.JasperReport jasperReport = net.sf.jasperreports.engine.JasperCompileManager
                    .compileReport(reportStream);
            net.sf.jasperreports.engine.data.JRBeanCollectionDataSource dataSource = new net.sf.jasperreports.engine.data.JRBeanCollectionDataSource(
                    tableStock.getItems());
            java.util.Map<String, Object> parameters = new java.util.HashMap<>();

            net.sf.jasperreports.engine.JasperPrint jasperPrint = net.sf.jasperreports.engine.JasperFillManager
                    .fillReport(jasperReport, parameters, dataSource);
            net.sf.jasperreports.view.JasperViewer.viewReport(jasperPrint, false);

        } catch (Exception e) {
            e.printStackTrace();
            Alert alert = new Alert(Alert.AlertType.ERROR, "Gagal mencetak laporan: " + e.getMessage());
            alert.showAndWait();
        }
    }

    @FXML
    private void handleExportExcel() {
        FileChooser fileChooser = new FileChooser();
        fileChooser.setTitle("Simpan Laporan Stock Opname");
        fileChooser.getExtensionFilters().add(new FileChooser.ExtensionFilter("Excel Files", "*.xlsx"));
        fileChooser.setInitialFileName("Laporan_Stock_Opname_" + LocalDate.now() + ".xlsx");

        File file = fileChooser.showSaveDialog(tableStock.getScene().getWindow());

        if (file != null) {
            try (Workbook workbook = new XSSFWorkbook()) {
                Sheet sheet = workbook.createSheet("Stock Opname");

                Row header = sheet.createRow(0);
                header.createCell(0).setCellValue("Barcode");
                header.createCell(1).setCellValue("Nama Barang");
                header.createCell(2).setCellValue("Kategori");
                header.createCell(3).setCellValue("Status");
                header.createCell(4).setCellValue("Qty Sistem");
                header.createCell(5).setCellValue("Satuan");
                header.createCell(6).setCellValue("Lokasi");

                int rowIdx = 1;
                for (Asset o : tableStock.getItems()) {
                    Row row = sheet.createRow(rowIdx++);
                    row.createCell(0).setCellValue(o.getBarcodeCode());
                    row.createCell(1).setCellValue(o.getName());
                    row.createCell(2).setCellValue(o.getCategoryName());
                    row.createCell(3).setCellValue(o.getStatus());
                    row.createCell(4).setCellValue(o.getQuantity());
                    row.createCell(5).setCellValue(o.getUnit());
                    row.createCell(6).setCellValue(o.getPlaces().replace("\n", ", "));
                }

                for (int i = 0; i < 7; i++) {
                    sheet.autoSizeColumn(i);
                }

                try (FileOutputStream fileOut = new FileOutputStream(file)) {
                    workbook.write(fileOut);
                }

                Alert alert = new Alert(Alert.AlertType.INFORMATION, "Data berhasil diexport ke Excel!");
                alert.showAndWait();

            } catch (Exception e) {
                Alert alert = new Alert(Alert.AlertType.ERROR, "Gagal mengexport file: " + e.getMessage());
                alert.showAndWait();
            }
        }
    }
}
