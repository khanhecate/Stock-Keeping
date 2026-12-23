package com.inventory.view;

import com.fasterxml.jackson.databind.JsonNode;
import com.inventory.util.IconView;
import com.inventory.util.Stock;
import com.inventory.util.Ui;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import javafx.geometry.Pos;
import javafx.scene.control.Button;
import javafx.scene.control.Label;
import javafx.scene.control.TextField;
import javafx.scene.control.Tooltip;
import javafx.scene.input.KeyCode;
import javafx.scene.input.KeyEvent;
import javafx.scene.layout.HBox;
import javafx.scene.layout.Priority;
import javafx.scene.layout.VBox;

/** Daftar barang dalam satu transaksi: pilih barang, jumlah, keterangan. Dipakai Barang Masuk dan Barang Keluar. */
public class ItemRows extends VBox {

    private static final int MAX_ITEMS = 50; // sama dengan server

    private final VBox rows = new VBox(10);
    private final Button add = new Button("Tambah Barang", new IconView("plus", 16, "#1d4ed8"));
    private List<JsonNode> assets = new ArrayList<>();
    private boolean checkStock;
    private boolean offline;
    private Integer placeId;
    private String placeName = "";

    public ItemRows() {
        setSpacing(12);
        add.getStyleClass().add("btn-link");
        add.setOnAction(e -> addRow().asset.requestFocus());
        getChildren().addAll(rows, add);
    }

    /** checkStock: jumlah tidak boleh melebihi stok (barang keluar). */
    public void setCheckStock(boolean value) { checkStock = value; }

    /** Offline: stoknya data lama, jadi kekurangan hanya diperingatkan. Keputusannya di tangan admin saat terkirim. */
    public void setOffline(boolean value) { offline = value; }

    /** Lokasi asal (barang keluar) atau lokasi simpan (barang masuk). Isian baris tidak berubah. */
    public void setPlace(Integer id, String name) {
        placeId = id;
        placeName = name == null ? "" : name;
        list().forEach(Row::showStock);
    }

    public void reset(List<JsonNode> choices) {
        assets = choices;
        rows.getChildren().clear();
        addRow();
    }

    /** Isi dengan baris-baris dari surat yang sudah ada. */
    public void load(List<JsonNode> choices, JsonNode items, String noteKey) {
        reset(choices);
        rows.getChildren().clear();
        for (JsonNode i : items) {
            Row row = addRow();
            choices.stream().filter(a -> a.path("asset_id").asInt() == i.path("asset_id").asInt()).findFirst().ifPresent(row.asset::setChoice);
            row.qty.setText(i.path("quantity").asText());
            row.note.setText(i.path(noteKey).isTextual() ? i.path(noteKey).asText() : "");
        }
        list().forEach(Row::showStock);
    }

    /** Belum ada barang yang dipilih. */
    public boolean isBlank() { return list().stream().allMatch(r -> r.id() == null); }

    /** Perbarui angka stok tanpa menghapus isian. */
    public void refreshStock(List<JsonNode> choices) {
        assets = choices;
        list().forEach(Row::showStock);
    }

    private List<Row> list() {
        return rows.getChildren().stream().map(n -> (Row) n).collect(Collectors.toList());
    }

    private Row addRow() {
        Row row = new Row();
        rows.getChildren().add(row);
        syncButtons();
        return row;
    }

    private void syncButtons() {
        List<Row> all = list();
        all.forEach(r -> r.remove.setDisable(all.size() == 1));
        add.setDisable(all.size() >= MAX_ITEMS);
    }

    /** Periksa semua baris, tandai yang salah, dan arahkan kursor ke yang pertama. */
    public boolean validate() {
        Row first = null;
        for (Row r : list()) {
            if (!r.validate() && first == null) first = r;
        }
        if (first != null) (first.id() == null ? first.asset : first.qty).requestFocus();
        return first == null;
    }

    public List<Map<String, Object>> toPayload() {
        return list().stream().map(r -> {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("asset_id", r.id());
            item.put("quantity", Integer.parseInt(r.qty.getText().trim()));
            item.put("note", r.note.getText().trim());
            return item;
        }).collect(Collectors.toList());
    }

    /** Baris-baris berbentuk sama dengan riwayat dari server. */
    public List<Map<String, Object>> toDisplay(Map<String, Object> head, String noteKey) {
        return list().stream().map(r -> {
            Map<String, Object> row = new LinkedHashMap<>(head);
            JsonNode a = r.asset.getChosen();
            row.put("asset_name", a.path("name").asText());
            row.put("barcode_code", a.path("barcode_code").asText(""));
            row.put("unit", a.path("unit").asText("pcs"));
            row.put("quantity", r.amount());
            row.put(noteKey, r.note.getText().trim());
            return row;
        }).collect(Collectors.toList());
    }

    private class Row extends VBox {
        final SuggestField<JsonNode> asset = new SuggestField<>();
        final TextField qty = new TextField();
        final TextField note = new TextField();
        final Button remove = new Button(null, new IconView("trash-2", 16, "#b91c1c"));
        final Label info = new Label();

        Row() {
            setSpacing(4);
            asset.setPromptText("Cari nama atau pindai barcode");
            asset.setAccessibleText("Barang");
            // Barang yang sudah ada di baris lain tidak ditawarkan lagi
            asset.configure(true, () -> {
                List<Integer> used = list().stream().filter(r -> r != this).map(Row::id).collect(Collectors.toList());
                return assets.stream()
                        .filter(a -> !used.contains(a.path("asset_id").asInt()))
                        .filter(a -> !checkStock || offline || a.path("quantity").asInt() > 0)
                        .collect(Collectors.toList());
            }, a -> a.path("name").asText(), a -> Stock.at(a, placeId) + " " + unit(a) + here(), a -> a.path("barcode_code").asText(""));
            asset.setMaxWidth(Double.MAX_VALUE);
            HBox.setHgrow(asset, Priority.ALWAYS);
            asset.setOnChoose(a -> {
                showStock();
                if (a != null) qty.requestFocus();
            });

            qty.setPromptText("Jumlah");
            qty.setAccessibleText("Jumlah");
            qty.setPrefWidth(90);
            qty.setMinWidth(90);
            qty.setAlignment(Pos.CENTER_RIGHT);
            qty.textProperty().addListener((o, a, b) -> {
                String digits = b.replaceAll("\\D", "");
                if (digits.length() > 9) digits = digits.substring(0, 9);
                if (!digits.equals(b)) qty.setText(digits);
                else showStock();
            });
            // Enter di kolom jumlah membuka baris berikutnya, supaya bisa terus memindai
            qty.addEventHandler(KeyEvent.KEY_PRESSED, e -> {
                if (e.getCode() != KeyCode.ENTER) return;
                e.consume();
                if (id() == null || qty.getText().isBlank()) return;
                List<Row> all = list();
                int next = all.indexOf(this) + 1;
                (next < all.size() ? all.get(next) : all.size() < MAX_ITEMS ? addRow() : this).asset.requestFocus();
            });

            note.setPromptText("Keterangan (opsional)");
            note.setAccessibleText("Keterangan barang");
            note.setPrefWidth(190);

            remove.getStyleClass().add("btn-icon");
            remove.setTooltip(new Tooltip("Hapus baris"));
            remove.setAccessibleText("Hapus baris barang");
            remove.setOnAction(e -> {
                rows.getChildren().remove(this);
                syncButtons();
            });

            info.getStyleClass().add("field-hint");
            info.setWrapText(true);
            Ui.show(info, false);
            HBox line = new HBox(10, asset, qty, note, remove);
            line.setAlignment(Pos.CENTER_LEFT);
            getChildren().addAll(line, info);
        }

        Integer id() { return asset.getChosen() == null ? null : asset.getChosen().path("asset_id").asInt(); }

        private String here() { return placeId == null ? "" : " di " + placeName; }

        private String unit(JsonNode a) { return a.path("unit").asText("pcs"); }

        /** Data terbaru barang ini (stok bisa berubah selama formulir terbuka). */
        private JsonNode current() {
            if (id() == null) return null;
            return assets.stream().filter(a -> a.path("asset_id").asInt() == id()).findFirst().orElse(asset.getChosen());
        }

        private int amount() { return qty.getText().isBlank() ? 0 : Integer.parseInt(qty.getText()); }

        void showStock() {
            JsonNode a = current();
            mark(asset, false);
            mark(qty, false);
            if (a == null) {
                Ui.show(info, false);
                return;
            }
            int stock = Stock.at(a, placeId);
            String others = Stock.elsewhere(a, placeId);
            int after = checkStock ? stock - amount() : stock + amount();
            if (after < 0 && offline) {
                hint("Stok terakhir diketahui" + here() + " " + stock + " " + unit(a) + ", kurang " + -after + "." + (others.isEmpty() ? "" : " Ada " + others + ".") + " Tetap bisa disimpan, nanti diperiksa admin.");
                return;
            }
            if (after < 0) {
                problem(qty, "Stok" + here() + " hanya " + stock + " " + unit(a) + "." + (others.isEmpty() ? "" : " Ada " + others + "."));
                return;
            }
            hint("Stok" + here() + " " + stock + " " + unit(a) + (amount() > 0 ? ", menjadi " + after + " " + unit(a) : "") + (others.isEmpty() ? "" : ". Lainnya: " + others));
        }

        boolean validate() {
            showStock();
            if (id() == null) {
                problem(asset, missingReason());
                return false;
            }
            if (amount() < 1) {
                problem(qty, "Isi jumlah minimal 1.");
                return false;
            }
            return !info.getStyleClass().contains("field-error");
        }

        /** Barang yang tidak ditawarkan tetap dijelaskan alasannya, terutama setelah memindai barcode. */
        private String missingReason() {
            String text = asset.getText().trim();
            if (text.isEmpty()) return "Pilih barangnya.";
            for (JsonNode a : assets) {
                if (!text.equalsIgnoreCase(a.path("barcode_code").asText("")) && !text.equalsIgnoreCase(a.path("name").asText())) continue;
                String name = a.path("name").asText();
                boolean used = list().stream().anyMatch(r -> r != this && r.id() != null && r.id() == a.path("asset_id").asInt());
                if (used) return name + " sudah ada di baris lain. Ubah jumlahnya di sana.";
                if (checkStock && !offline && a.path("quantity").asInt() <= 0) return "Stok " + name + " habis.";
            }
            return "\"" + text + "\" tidak ada di daftar. Pilih dari saran yang muncul.";
        }

        private void mark(TextField field, boolean invalid) {
            field.pseudoClassStateChanged(javafx.css.PseudoClass.getPseudoClass("invalid"), invalid);
        }

        private void problem(TextField field, String message) {
            mark(field, true);
            info.getStyleClass().setAll("label", "field-error");
            info.setText(message);
            Ui.show(info, true);
        }

        private void hint(String message) {
            info.getStyleClass().setAll("label", "field-hint");
            info.setText(message);
            Ui.show(info, true);
        }
    }
}
