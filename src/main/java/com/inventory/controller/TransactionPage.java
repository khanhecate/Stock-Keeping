package com.inventory.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.inventory.api.ApiClient;
import com.inventory.api.ApiException;
import com.inventory.offline.QueueItem;
import com.inventory.offline.Sync;
import com.inventory.util.IconView;
import com.inventory.util.Navigator;
import com.inventory.util.Ui;
import com.inventory.view.Banner;
import com.inventory.view.ItemRows;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;
import javafx.fxml.FXML;
import javafx.beans.property.ReadOnlyObjectWrapper;
import javafx.geometry.Bounds;
import javafx.geometry.Pos;
import javafx.application.Platform;
import javafx.beans.value.ChangeListener;
import javafx.beans.value.WeakChangeListener;
import javafx.scene.Node;
import javafx.scene.control.Button;
import javafx.scene.control.ButtonBase;
import javafx.scene.control.Label;
import javafx.scene.control.ScrollPane;
import javafx.scene.control.TableCell;
import javafx.scene.control.TableColumn;
import javafx.scene.control.TableView;
import javafx.scene.control.TextField;
import javafx.scene.control.Tooltip;
import javafx.scene.layout.HBox;
import javafx.scene.layout.VBox;

/** Bagian yang sama antara Barang Masuk dan Barang Keluar: daftar riwayat, formulir, dan pengiriman ke server. */
public abstract class TransactionPage {

    /** Satu transaksi: baris-baris barang yang disimpan bersama. */
    protected static final class Transaction {
        final JsonNode head;
        final List<JsonNode> items = new ArrayList<>();
        QueueItem queued; // terisi bila masih menunggu di komputer ini
        Transaction(JsonNode head) { this.head = head; }
        String text(String key) { return head.path(key).asText("").replace("null", ""); }
    }

    @FXML protected VBox paneList, paneForm, formBody;
    @FXML protected ScrollPane formScroll;
    @FXML protected TextField txtFilter;
    @FXML protected TableView<Transaction> table;
    @FXML protected TableColumn<Transaction, Transaction> colDate, colNumber, colParty, colItems, colAction;
    @FXML protected Label lblStale;
    @FXML protected Banner listBanner, formBanner;
    @FXML protected ItemRows itemRows;
    @FXML protected Button btnSave, btnCancel;

    private List<Transaction> all = new ArrayList<>();
    private boolean loadFailed;
    private String saveText;
    private int loadCount;
    private final ChangeListener<Object> refresher = (o, a, b) -> {
        if (paneList.isVisible()) load(false);
    };

    // ---- yang berbeda per halaman
    protected abstract String type();              // inbound | outbound
    protected abstract String endpoint();          // /inbounds | /outbounds
    protected abstract String noun();              // "barang masuk" | "barang keluar"
    protected abstract String idKey();
    protected abstract String noteKey();
    protected abstract String groupKey(JsonNode row);
    protected abstract String searchText(Transaction t);
    protected abstract List<String> choicePaths();
    protected abstract void fillChoices(Sync.Snapshot data);
    /** Isi formulir dalam bentuk baris riwayat, untuk ditampilkan selama belum terkirim. */
    protected abstract Map<String, Object> displayHead();
    protected abstract void clearFields();
    protected abstract boolean validateFields();
    protected abstract Map<String, Object> payload();

    /** Kirim atau simpan ke antrean; dijalankan di luar thread tampilan. */
    protected Sync.Saved submit(Map<String, Object> payload, List<Map<String, Object>> display) throws ApiException {
        return Sync.submit(type(), payload, display);
    }
    /** Barang yang bisa dipilih beserta stoknya. */
    protected List<JsonNode> itemChoices(JsonNode assets) { return toList(assets); }

    protected void setup() {
        saveText = btnSave.getText();
        table.setColumnResizePolicy(TableView.CONSTRAINED_RESIZE_POLICY_FLEX_LAST_COLUMN);
        table.setSelectionModel(null); // baris tidak punya tindakan pilih
        for (TableColumn<Transaction, ?> c : table.getColumns()) {
            c.setSortable(false);
            c.setReorderable(false);
        }
        txtFilter.textProperty().addListener((o, a, b) -> applyFilter());
        itemRows.setCheckStock("outbound".equals(type()));
        column(colItems, t -> {
            VBox box = new VBox(2);
            box.setAlignment(Pos.CENTER_LEFT);
            for (JsonNode i : t.items) {
                String note = i.path(noteKey()).asText("").replace("null", "");
                String text = i.path("quantity").asInt() + " " + i.path("unit").asText("pcs") + "  " + i.path("asset_name").asText();
                box.getChildren().add(line(text + (note.isBlank() ? "" : " (" + note + ")"), "cell-main"));
            }
            return box;
        });
        formScroll.sceneProperty().addListener((o, a, scene) -> {
            if (scene != null) scene.focusOwnerProperty().addListener(new WeakChangeListener<>(focusScroller));
        });
        Ui.show(paneForm, false);
        Ui.show(lblStale, false);
        Sync.versionProperty().addListener(new WeakChangeListener<>(refresher));
        ApiClient.statusProperty().addListener(new WeakChangeListener<>(refresher));
        load(false);
    }

    // ================= RIWAYAT =================

    protected static void column(TableColumn<Transaction, Transaction> col, Function<Transaction, Node> build) {
        col.setCellValueFactory(d -> new ReadOnlyObjectWrapper<>(d.getValue()));
        col.setCellFactory(c -> new TableCell<>() {
            @Override protected void updateItem(Transaction t, boolean empty) {
                super.updateItem(t, empty);
                setGraphic(empty || t == null ? null : build.apply(t));
            }
        });
    }

    /** Satu baris teks; yang terpotong bisa dibaca lewat tooltip. */
    protected static Label line(String text, String style) {
        Label l = new Label(text == null || text.isBlank() ? "-" : text);
        l.getStyleClass().add(style);
        if (text != null && text.length() > 28) l.setTooltip(new Tooltip(text));
        return l;
    }

    /** Nomor otomatis dibuat server, jadi yang masih menunggu di komputer ini belum punya. */
    protected static String numberText(Transaction t, String key, boolean auto) {
        return t.text(key).isBlank() && t.queued != null && auto ? "Dibuat saat terkirim" : t.text(key);
    }

    protected static Node lines(String main, String sub) {
        VBox box = new VBox(2, line(main, "cell-main"));
        box.setAlignment(Pos.CENTER_LEFT);
        if (sub != null && !sub.isBlank() && !sub.equals(main)) box.getChildren().add(line(sub, "cell-sub"));
        return box;
    }

    /** Tanggal transaksi, dengan keterangan bila belum sampai ke server. */
    protected static Node dateCell(Transaction t, String key) {
        String date = Ui.longDate(t.text(key));
        if (t.queued == null) return line(date, "cell-main");
        boolean problem = t.queued.state().equals("problem");
        Label state = line(problem ? "Tidak terkirim" : "Belum terkirim", "cell-sub");
        state.getStyleClass().add(problem ? "status-bad" : "status-wait");
        VBox box = new VBox(2, line(date, "cell-main"), state);
        box.setAlignment(Pos.CENTER_LEFT);
        return box;
    }

    @FXML
    protected void reload() { load(true); }

    protected void load(boolean force) {
        int mine = ++loadCount;
        if (table.getItems().isEmpty()) table.setPlaceholder(placeholder("Memuat riwayat..."));
        ApiClient.run(() -> Sync.read(List.of(endpoint()), force), snap -> {
            if (mine != loadCount) return; // sudah ada muatan yang lebih baru
            Map<String, Transaction> groups = new LinkedHashMap<>();
            for (JsonNode row : snap.get(endpoint())) groups.computeIfAbsent(groupKey(row), k -> new Transaction(row)).items.add(row);
            all = queuedItems();
            all.addAll(groups.values());
            lblStale.setText(snap.offline() ? Sync.offlineReason() + " Riwayat ini data terakhir, " + Ui.dateTime(snap.cachedAt()) + "." : "");
            Ui.show(lblStale, snap.offline());
            if (loadFailed) listBanner.hide();
            loadFailed = false;
            applyFilter();
        }, e -> {
            if (mine != loadCount) return;
            all = queuedItems();
            applyFilter();
            table.setPlaceholder(placeholder("Riwayat belum bisa dimuat."));
            loadFailed = true;
            listBanner.error(e.getMessage(), "Coba Lagi", this::reload);
        });
    }

    /** Transaksi jenis ini yang belum terkirim, terbaru dulu. */
    private List<Transaction> queuedItems() {
        List<Transaction> list = new ArrayList<>();
        for (QueueItem q : Sync.items()) {
            if (!q.type().equals(type()) || !(q.waiting() || q.state().equals("problem"))) continue;
            Transaction t = new Transaction(q.display().path(0));
            t.queued = q;
            q.display().forEach(t.items::add);
            list.add(0, t);
        }
        return list;
    }

    private static Label placeholder(String text) {
        Label l = new Label(text);
        l.getStyleClass().add("placeholder");
        return l;
    }

    private void applyFilter() {
        String q = txtFilter.getText().trim().toLowerCase();
        table.getItems().setAll(all.stream().filter(t -> {
            String items = t.items.stream().map(i -> i.path("asset_name").asText() + " " + i.path("barcode_code").asText()).collect(Collectors.joining(" "));
            return (searchText(t) + " " + items).toLowerCase().contains(q);
        }).collect(Collectors.toList()));
        table.setPlaceholder(placeholder(q.isEmpty() ? "Belum ada catatan " + noun() + "." : "Tidak ada yang cocok dengan \"" + txtFilter.getText().trim() + "\"."));
    }

    protected Node actions(Transaction t, Button... extra) {
        HBox box = new HBox(6);
        box.getStyleClass().add("row-actions");
        if (t.queued != null) return box; // diurus di halaman Belum Terkirim
        box.getChildren().addAll(extra);
        if (ApiClient.can("admin_modules")) {
            Button del = new Button(null, new IconView("trash-2", 16, "#b91c1c"));
            del.getStyleClass().add("btn-icon");
            del.setTooltip(new Tooltip("Hapus dan kembalikan stok"));
            del.setAccessibleText("Hapus transaksi");
            del.setOnAction(e -> remove(t, del));
            box.getChildren().add(del);
        }
        return box;
    }

    /** Apa yang terjadi pada stok bila baris ini dihapus. */
    private String undoText(JsonNode i) {
        String amount = i.path("quantity").asInt() + " " + i.path("unit").asText(""), to = i.path("location_name").asText("");
        String from = i.path("origin_location_name").asText("");
        boolean placed = i.path("location_id").isNumber();
        if ("inbound".equals(type())) return "stok berkurang " + amount + (placed ? " di " + to : "");
        if (i.path("origin_location_id").isNumber() && placed) return amount + " kembali dari " + to + " ke " + from;
        return "stok bertambah " + amount + (from.isEmpty() || from.equals("null") ? "" : " di " + from);
    }

    private void remove(Transaction t, ButtonBase button) {
        String list = t.items.stream()
                .map(i -> "- " + i.path("asset_name").asText() + ": " + undoText(i))
                .collect(Collectors.joining("\n"));
        if (!Ui.confirmRisky("Hapus catatan " + noun() + " ini?", list + "\n\nCatatan yang dihapus tidak bisa dipulihkan.", "Hapus")) return;
        button.setDisable(true);
        ApiClient.run(() -> ApiClient.delete(endpoint() + "/" + t.head.path(idKey()).asLong()), res -> {
            listBanner.success(res.path("message").asText());
            load(false);
        }, e -> {
            button.setDisable(false);
            loadFailed = false;
            listBanner.error(e.getMessage());
            load(false);
        });
    }

    // ================= FORMULIR =================

    /** Gulir ke isian yang sedang aktif, termasuk yang salah dan baris barang baru di bawah layar. */
    private final ChangeListener<Node> focusScroller = (o, a, node) -> {
        if (node != null) Platform.runLater(() -> scrollTo(node));
    };

    private void scrollTo(Node node) {
        Node p = node;
        while (p != null && p != formBody) p = p.getParent();
        if (p == null || !paneForm.isVisible()) return;
        formScroll.layout();
        Bounds b = formBody.sceneToLocal(node.localToScene(node.getBoundsInLocal()));
        double view = formScroll.getViewportBounds().getHeight(), hidden = formBody.getHeight() - view;
        if (hidden <= 0) return;
        double top = formScroll.getVvalue() * hidden;
        double from = b.getMinY() - 30, to = b.getMaxY() + 34; // beri ruang untuk label dan pesan di bawahnya
        if (from < top) formScroll.setVvalue(Math.max(0, from / hidden));
        else if (to > top + view) formScroll.setVvalue(Math.min(1, (to - view) / hidden));
    }

    @FXML
    protected void openForm(javafx.event.ActionEvent event) {
        Button source = (Button) event.getSource();
        source.setDisable(true);
        listBanner.hide();
        ApiClient.run(() -> Sync.read(choicePaths(), false), snap -> {
            source.setDisable(false);
            itemRows.setOffline(snap.offline());
            itemRows.reset(toList(snap.get("/assets")));
            fillChoices(snap);
            clearFields();
            formBanner.hide();
            if (snap.offline()) {
                formBanner.info(Sync.offlineReason() + " Stok yang tampil dari data terakhir, " + Ui.dateTime(snap.cachedAt()) + ". Transaksi disimpan di komputer ini dan dikirim otomatis nanti.");
            }
            setBusy(false);
            formScroll.setVvalue(0);
            Ui.show(paneList, false);
            Ui.show(paneForm, true);
        }, e -> {
            source.setDisable(false);
            listBanner.error(e.getMessage());
        });
    }

    @FXML
    protected void closeForm() {
        Ui.show(paneForm, false);
        Ui.show(paneList, true);
        load(false);
    }

    @FXML
    protected void handleSave() {
        formBanner.hide();
        boolean fields = validateFields();
        boolean items = itemRows.validate();
        if (!fields || !items) {
            formBanner.error("Ada isian yang perlu diperbaiki.");
            return;
        }
        Map<String, Object> payload = payload();
        payload.put("items", itemRows.toPayload());
        List<Map<String, Object>> display = itemRows.toDisplay(displayHead(), noteKey());

        setBusy(true);
        Navigator.setLeaveGuard(() -> Ui.confirmRisky("Penyimpanan belum selesai",
                "Kalau halaman ini ditinggalkan, periksa riwayat dan halaman Belum Terkirim untuk memastikan transaksinya tersimpan.", "Tinggalkan"));
        ApiClient.run(() -> submit(payload, display), result -> {
            Navigator.setLeaveGuard(null);
            closeForm();
            saved(result);
        }, e -> {
            Navigator.setLeaveGuard(null);
            setBusy(false);
            formBanner.error(e.getMessage());
            formScroll.setVvalue(0);
            refreshStock();
        });
    }

    protected void saved(Sync.Saved result) {
        if (result.queued()) listBanner.info(result.message());
        else listBanner.success(result.message());
    }

    /** Stok bisa berubah karena transaksi orang lain selama formulir terbuka. */
    private void refreshStock() {
        ApiClient.run(() -> Sync.read(List.of("/assets"), false), snap -> {
            itemRows.setOffline(snap.offline());
            itemRows.refreshStock(itemChoices(snap.get("/assets")));
        }, e -> { });
    }

    protected void setSaveText(String text) {
        saveText = text;
        btnSave.setText(text);
    }

    private void setBusy(boolean busy) {
        formBody.setDisable(busy);
        btnSave.setDisable(busy);
        btnCancel.setDisable(busy);
        btnSave.setText(busy ? "Menyimpan..." : saveText);
    }

    protected static List<JsonNode> toList(JsonNode array) {
        List<JsonNode> list = new ArrayList<>();
        array.forEach(list::add);
        return list;
    }

    protected static String trimmed(TextField field) { return field.getText() == null ? "" : field.getText().trim(); }

}
