package com.inventory.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.inventory.api.ApiClient;
import com.inventory.offline.QueueItem;
import com.inventory.offline.Sync;
import com.inventory.util.Ui;
import com.inventory.view.Banner;
import java.util.List;
import java.util.function.Function;
import java.util.stream.Collectors;
import javafx.beans.binding.Bindings;
import javafx.beans.property.ReadOnlyObjectWrapper;
import javafx.beans.value.ChangeListener;
import javafx.beans.value.WeakChangeListener;
import javafx.fxml.FXML;
import javafx.geometry.Pos;
import javafx.scene.Node;
import javafx.scene.control.Button;
import javafx.scene.control.Label;
import javafx.scene.control.TableCell;
import javafx.scene.control.TableColumn;
import javafx.scene.control.TableView;
import javafx.scene.layout.VBox;

/** Transaksi yang masih tersimpan di komputer ini: menunggu dikirim, ditolak, atau diperiksa admin. */
public class OfflineQueueController {

    @FXML private TableView<QueueItem> table;
    @FXML private TableColumn<QueueItem, QueueItem> colTime, colType, colItems, colStatus, colAction;
    @FXML private Banner banner;
    @FXML private Button btnSend;

    private boolean troubleShown;
    private final ChangeListener<Object> refresher = (o, a, b) -> load();

    @FXML
    public void initialize() {
        table.setColumnResizePolicy(TableView.CONSTRAINED_RESIZE_POLICY_FLEX_LAST_COLUMN);
        table.setSelectionModel(null);
        table.getColumns().forEach(c -> {
            c.setSortable(false);
            c.setReorderable(false);
        });
        Label empty = new Label("Semua transaksi sudah terkirim.");
        empty.getStyleClass().add("placeholder");
        table.setPlaceholder(empty);

        column(colTime, q -> {
            String[] time = Ui.dateTime(q.recordedAt()).split(", ");
            return text(time[0], time[1] + (Sync.isMine(q) ? "" : " oleh " + q.username()));
        });
        column(colType, q -> {
            JsonNode head = q.display().path(0);
            boolean in = q.type().equals("inbound");
            String party = in ? head.path("supplier_name").asText("") : head.path("customer_name").asText(head.path("location_name").asText(""));
            return text(in ? "Barang Masuk" : "Barang Keluar", party);
        });
        column(colItems, q -> {
            VBox box = new VBox(2);
            box.setAlignment(Pos.CENTER_LEFT);
            for (JsonNode i : q.display()) {
                box.getChildren().add(TransactionPage.line(i.path("quantity").asInt() + " " + i.path("unit").asText("pcs") + "  " + i.path("asset_name").asText(), "cell-main"));
            }
            return box;
        });
        column(colStatus, this::status);
        column(colAction, this::action);

        Sync.versionProperty().addListener(new WeakChangeListener<>(refresher));
        ApiClient.statusProperty().addListener(new WeakChangeListener<>(refresher));
        load();
    }

    private static void column(TableColumn<QueueItem, QueueItem> col, Function<QueueItem, Node> build) {
        col.setCellValueFactory(d -> new ReadOnlyObjectWrapper<>(d.getValue()));
        col.setCellFactory(c -> new TableCell<>() {
            @Override protected void updateItem(QueueItem q, boolean empty) {
                super.updateItem(q, empty);
                setGraphic(empty || q == null ? null : build.apply(q));
            }
        });
    }

    private static Node text(String main, String sub) { return TransactionPage.lines(main, sub); }

    private Node status(QueueItem q) {
        String title, detail = q.message();
        boolean bad = false;
        switch (q.state()) {
            case "review" -> title = "Diperiksa admin";
            case "rejected" -> { title = "Ditolak admin"; bad = true; }
            case "problem" -> { title = "Tidak bisa dikirim"; bad = true; }
            default -> {
                title = "Menunggu dikirim";
                if (!Sync.isMine(q)) detail = "Terkirim saat " + q.username() + " login di komputer ini.";
            }
        }
        Label head = new Label(title);
        head.getStyleClass().addAll("cell-main", bad ? "status-bad" : "status-wait");
        VBox box = new VBox(2, head);
        box.setAlignment(Pos.CENTER_LEFT);
        if (detail != null && !detail.isBlank()) {
            Label sub = new Label(detail);
            sub.getStyleClass().add("cell-sub");
            sub.setWrapText(true);
            sub.setMinHeight(VBox.USE_PREF_SIZE);
            // Tinggi baris tabel dihitung tanpa lebar kolom, jadi lebarnya diberikan di sini
            sub.prefWidthProperty().bind(Bindings.max(180, colStatus.widthProperty().subtract(24)));
            sub.setMinWidth(180);
            sub.maxWidthProperty().bind(sub.prefWidthProperty());
            box.getChildren().add(sub);
        }
        return box;
    }

    private Node action(QueueItem q) {
        if (!Sync.isMine(q)) return null;
        boolean closed = q.state().equals("review") || q.state().equals("rejected");
        // Yang mungkin sudah sampai ke server tidak bisa dibatalkan dari sini
        if (q.waiting() && q.attempted()) return null;
        Button b = new Button(closed ? "Tutup" : "Batalkan");
        b.getStyleClass().add("btn-secondary");
        b.setOnAction(e -> remove(q, closed, b));
        return b;
    }

    private void remove(QueueItem q, boolean closed, Button b) {
        if (!closed) {
            String items = java.util.stream.StreamSupport.stream(q.display().spliterator(), false)
                    .map(i -> "- " + i.path("quantity").asInt() + " " + i.path("unit").asText("") + " " + i.path("asset_name").asText())
                    .collect(Collectors.joining("\n"));
            String note = q.state().equals("problem") ? "\n\nPeriksa dulu riwayat transaksi untuk memastikan ini memang belum tercatat." : "";
            if (!Ui.confirmRisky("Batalkan transaksi ini?", items + "\n\nTransaksi dihapus dari komputer ini dan tidak akan dikirim." + note, "Batalkan Transaksi")) return;
        }
        b.setDisable(true);
        ApiClient.run(() -> Sync.remove(q), removed -> {
            if (!removed) banner.error("Keadaan transaksi ini baru saja berubah, jadi tidak dibatalkan. Periksa lagi daftarnya.");
            load();
        }, e -> {
            b.setDisable(false);
            banner.error(e.getMessage());
        });
    }

    @FXML
    private void handleSend() {
        banner.hide();
        btnSend.setDisable(true);
        btnSend.setText("Mengirim...");
        ApiClient.run(Sync::sendNow, sent -> {
            load();
            if (Sync.trouble() == null && !ApiClient.isOnline()) banner.error("Server masih terputus. Transaksi aman di komputer ini dan dikirim otomatis nanti.");
        }, e -> {
            load();
            banner.error(e.getMessage());
        });
    }

    private void load() {
        List<QueueItem> items = Sync.items();
        table.getItems().setAll(items);
        if (Sync.trouble() != null) banner.error("Transaksi belum bisa dikirim. " + Sync.trouble());
        else if (troubleShown) banner.hide();
        troubleShown = Sync.trouble() != null;
        btnSend.setText("Kirim Sekarang");
        btnSend.setDisable(items.stream().noneMatch(q -> Sync.isMine(q) && q.waiting()));
    }
}
