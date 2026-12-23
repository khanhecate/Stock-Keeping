package com.inventory.view;

import com.inventory.util.Ui;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Consumer;
import java.util.function.Function;
import java.util.function.Supplier;
import java.util.stream.Collectors;
import javafx.geometry.Bounds;
import javafx.scene.control.Label;
import javafx.scene.control.ListCell;
import javafx.scene.control.ListView;
import javafx.scene.control.TextField;
import javafx.scene.input.KeyEvent;
import javafx.scene.layout.HBox;
import javafx.scene.layout.Priority;
import javafx.stage.Popup;

/**
 * Kolom teks dengan daftar saran yang tersaring saat mengetik.
 * mustChoose = true: isinya harus salah satu pilihan (barang). false: boleh teks baru (pelanggan, alamat).
 * Pemindai barcode mengetik kode lalu Enter, jadi kode yang persis sama langsung terpilih.
 */
public class SuggestField<T> extends TextField {

    private static final int MAX_SHOWN = 50;
    private static final double ROW = 36;

    private final Popup popup = new Popup();
    private final ListView<T> list = new ListView<>();
    private Supplier<List<T>> options = ArrayList::new;
    private Function<T, String> label = String::valueOf;
    private Function<T, String> hint = o -> "";
    private Function<T, String> code = o -> "";
    private Consumer<T> onChoose = o -> { };
    private boolean mustChoose;
    private T chosen;
    private boolean updating;

    public SuggestField() {
        list.getStylesheets().add(Ui.STYLESHEET);
        list.getStyleClass().add("suggest-list");
        list.setFocusTraversable(false);
        list.setFixedCellSize(ROW);
        list.setCellFactory(v -> new Row());
        popup.getContent().add(list);
        popup.setAutoHide(true);
        popup.setConsumeAutoHidingEvents(false);

        textProperty().addListener((obs, old, text) -> {
            if (updating) return;
            if (chosen != null) {
                chosen = null;
                onChoose.accept(null);
            }
            if (isFocused()) suggest(text);
        });
        focusedProperty().addListener((obs, was, focused) -> {
            if (focused) {
                suggest(chosen != null ? "" : getText());
            } else {
                popup.hide();
                if (chosen == null) exactMatch();
            }
        });
        setOnMouseClicked(e -> { if (!popup.isShowing()) suggest(chosen != null ? "" : getText()); });
        addEventFilter(KeyEvent.KEY_PRESSED, this::onKey);
    }

    public void configure(boolean mustChoose, Supplier<List<T>> options, Function<T, String> label,
                          Function<T, String> hint, Function<T, String> code) {
        this.mustChoose = mustChoose;
        this.options = options;
        this.label = label;
        this.hint = hint;
        this.code = code;
    }

    /** Dipanggil saat pilihan berubah; null bila pilihannya dibatalkan. */
    public void setOnChoose(Consumer<T> handler) { onChoose = handler; }

    public T getChosen() { return chosen; }

    /** Pilih dari program, tanpa memanggil onChoose. */
    public void setChoice(T option) {
        updating = true;
        chosen = option;
        setText(label.apply(option));
        updating = false;
        popup.hide();
    }

    public void clearChoice() {
        updating = true;
        chosen = null;
        clear();
        updating = false;
        popup.hide();
    }

    private void onKey(KeyEvent e) {
        switch (e.getCode()) {
            case DOWN -> {
                if (!popup.isShowing()) suggest(chosen != null ? "" : getText());
                else move(1);
                e.consume();
            }
            case UP -> {
                if (popup.isShowing()) {
                    move(-1);
                    e.consume();
                }
            }
            case ENTER -> {
                T pick = popup.isShowing() ? list.getSelectionModel().getSelectedItem() : null;
                if (pick != null) choose(pick);
                else if (exactMatch()) popup.hide();
                else if (mustChoose && popup.isShowing() && list.getItems().size() == 1) choose(list.getItems().get(0));
                e.consume();
            }
            case ESCAPE -> {
                if (popup.isShowing()) {
                    popup.hide();
                    e.consume();
                }
            }
            default -> { }
        }
    }

    private void move(int step) {
        int size = list.getItems().size();
        if (size == 0) return;
        int next = Math.floorMod(list.getSelectionModel().getSelectedIndex() + step, size);
        if (list.getSelectionModel().isEmpty() && step < 0) next = size - 1;
        list.getSelectionModel().select(next);
        list.scrollTo(next);
    }

    /** Teks yang persis sama dengan kode atau nama langsung dianggap memilih. */
    private boolean exactMatch() {
        String text = getText() == null ? "" : getText().trim();
        if (text.isEmpty()) return false;
        List<T> found = options.get().stream()
                .filter(o -> text.equalsIgnoreCase(code.apply(o)) || text.equalsIgnoreCase(label.apply(o)))
                .collect(Collectors.toList());
        if (found.size() != 1) return false;
        choose(found.get(0));
        return true;
    }

    private void choose(T option) {
        updating = true;
        setText(label.apply(option));
        positionCaret(getText().length());
        updating = false;
        chosen = option;
        popup.hide();
        onChoose.accept(option);
    }

    private void suggest(String text) {
        String q = text == null ? "" : text.trim().toLowerCase();
        List<T> found = options.get().stream()
                .filter(o -> (label.apply(o) + " " + code.apply(o) + " " + hint.apply(o)).toLowerCase().contains(q))
                .limit(MAX_SHOWN).collect(Collectors.toList());
        list.getItems().setAll(found);
        list.getSelectionModel().clearSelection();
        if (found.isEmpty() && !mustChoose || getScene() == null || getScene().getWindow() == null || !getScene().getWindow().isShowing()) {
            popup.hide();
            return;
        }
        list.setPlaceholder(new Label(options.get().isEmpty() ? "Belum ada barang yang bisa dipilih" : "Tidak ada yang cocok"));
        list.setPrefWidth(Math.max(getWidth(), 320));
        list.setPrefHeight(Math.max(1, Math.min(7, found.size())) * ROW + 10);
        Bounds b = localToScreen(getBoundsInLocal());
        if (b != null) popup.show(this, b.getMinX(), b.getMaxY() + 4);
    }

    private class Row extends ListCell<T> {
        private final Label name = new Label();
        private final Label side = new Label();
        private final HBox box = new HBox(12, name, side);

        Row() {
            name.setMaxWidth(Double.MAX_VALUE);
            name.setMinWidth(0);
            HBox.setHgrow(name, Priority.ALWAYS);
            side.getStyleClass().add("suggest-hint");
            side.setMaxWidth(220);
            box.setMaxWidth(Double.MAX_VALUE);
            box.setAlignment(javafx.geometry.Pos.CENTER_LEFT);
            setPrefWidth(0);
            // Ditekan, bukan diklik: kolomnya belum sempat kehilangan fokus
            setOnMousePressed(e -> { if (getItem() != null) choose(getItem()); });
        }

        @Override protected void updateItem(T item, boolean empty) {
            super.updateItem(item, empty);
            setText(null);
            setGraphic(empty || item == null ? null : box);
            if (!empty && item != null) {
                name.setText(label.apply(item));
                side.setText(hint.apply(item));
            }
        }
    }
}
