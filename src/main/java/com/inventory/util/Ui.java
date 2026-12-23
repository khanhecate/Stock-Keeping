package com.inventory.util;

import java.time.DateTimeException;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.Locale;
import java.util.function.Predicate;
import javafx.application.HostServices;
import javafx.collections.ListChangeListener;
import javafx.css.PseudoClass;
import javafx.scene.Node;
import javafx.scene.control.Alert;
import javafx.scene.control.Button;
import javafx.scene.control.ButtonBar;
import javafx.scene.control.ButtonType;
import javafx.scene.control.DateCell;
import javafx.scene.control.DialogPane;
import javafx.scene.control.DatePicker;
import javafx.scene.control.Label;
import javafx.scene.image.Image;
import javafx.stage.Stage;
import javafx.stage.Window;
import javafx.util.StringConverter;

/** Potongan tampilan yang dipakai beberapa halaman. */
public final class Ui {

    public static final String STYLESHEET = Ui.class.getResource("/styles/Styles.css").toExternalForm();
    private static final PseudoClass INVALID = PseudoClass.getPseudoClass("invalid");
    private static final DateTimeFormatter INPUT_DATE = DateTimeFormatter.ofPattern("dd/MM/yyyy");
    private static final DateTimeFormatter LONG_DATE = DateTimeFormatter.ofPattern("d MMM yyyy", new Locale("id", "ID"));

    private static final Image ICON = new Image(Ui.class.getResource("/img/app-icon.png").toExternalForm());

    private static HostServices host;

    private Ui() { }

    /** Dipanggil sekali saat aplikasi mulai. */
    public static void start(HostServices services) {
        host = services;
        dockIcon();
        Locale.setDefault(Locale.Category.FORMAT, new Locale("id", "ID")); // nama bulan dan hari di kalender
        // Semua dialog (Alert) ikut memakai gaya aplikasi
        Window.getWindows().addListener((ListChangeListener<Window>) change -> {
            while (change.next()) {
                for (Window w : change.getAddedSubList()) {
                    if (w instanceof Stage stage && stage.getIcons().isEmpty()) stage.getIcons().add(ICON);
                    if (w.getScene() != null && w.getScene().getRoot() instanceof DialogPane pane && !pane.getStylesheets().contains(STYLESHEET)) {
                        pane.getStylesheets().add(STYLESHEET);
                    }
                }
            }
        });
    }

    /** Icon Dock di macOS; di sistem lain icon jendela sudah cukup. */
    private static void dockIcon() {
        if (!System.getProperty("os.name").toLowerCase().contains("mac")) return;
        Thread t = new Thread(() -> {
            try {
                java.awt.Taskbar.getTaskbar().setIconImage(javax.imageio.ImageIO.read(Ui.class.getResource("/img/app-icon-dock.png")));
            } catch (java.io.IOException | RuntimeException e) {
                System.err.println("Icon Dock tidak terpasang: " + e.getMessage());
            }
        }, "dock-icon");
        t.setDaemon(true);
        t.start();
    }

    /** Buka file dengan aplikasi bawaan komputer (misalnya PDF). */
    public static void open(java.io.File file) {
        if (host != null) host.showDocument(file.toURI().toString());
    }

    /** Hari ini menurut WIB, sama dengan aturan server. */
    public static LocalDate today() { return LocalDate.now(ZoneId.of("Asia/Jakarta")); }

    /** "2026-12-23" menjadi "23 Des 2026". */
    public static String longDate(String iso) {
        try {
            return LocalDate.parse(iso.substring(0, 10)).format(LONG_DATE);
        } catch (RuntimeException e) {
            return iso == null || iso.isBlank() ? "-" : iso;
        }
    }

    /** Waktu komputer ini, misalnya "23 Des 2026, 10.15". */
    public static String dateTime(java.time.Instant time) {
        return time.atZone(ZoneId.systemDefault()).format(DateTimeFormatter.ofPattern("d MMM yyyy, HH.mm", new Locale("id", "ID")));
    }

    public static void setupDate(DatePicker picker, Predicate<LocalDate> allowed) {
        picker.setPromptText("hh/bb/tttt");
        picker.setConverter(new StringConverter<>() {
            @Override public String toString(LocalDate d) { return d == null ? "" : d.format(INPUT_DATE); }
            @Override public LocalDate fromString(String s) {
                try {
                    return s == null || s.isBlank() ? null : LocalDate.parse(s.trim(), INPUT_DATE);
                } catch (DateTimeException e) {
                    return null;
                }
            }
        });
        picker.setDayCellFactory(p -> new DateCell() {
            @Override public void updateItem(LocalDate day, boolean empty) {
                super.updateItem(day, empty);
                setDisable(empty || !allowed.test(day));
            }
        });
    }

    /** Tampilkan pesan di bawah isian (null = hapus) dan tandai kotaknya. */
    public static void fieldError(Node field, Label label, String message) {
        field.pseudoClassStateChanged(INVALID, message != null);
        label.setText(message == null ? "" : message);
        show(label, message != null);
    }

    public static void show(Node node, boolean visible) {
        node.setVisible(visible);
        node.setManaged(visible);
    }

    /** Konfirmasi dengan nama tindakan yang jelas pada tombolnya. */
    public static boolean confirm(String title, String message, String action) {
        return ask(title, message, action, false);
    }

    /** Untuk tindakan yang tidak bisa dibatalkan: Enter berarti Batal. */
    public static boolean confirmRisky(String title, String message, String action) {
        return ask(title, message, action, true);
    }

    private static boolean ask(String title, String message, String action, boolean risky) {
        ButtonType yes = new ButtonType(action, ButtonBar.ButtonData.OK_DONE);
        ButtonType no = new ButtonType("Batal", ButtonBar.ButtonData.CANCEL_CLOSE);
        Alert alert = new Alert(Alert.AlertType.CONFIRMATION, message, yes, no);
        alert.setTitle("StockKeeping");
        if (risky) {
            ((Button) alert.getDialogPane().lookupButton(yes)).setDefaultButton(false);
            ((Button) alert.getDialogPane().lookupButton(no)).setDefaultButton(true);
        }
        Window.getWindows().stream().filter(w -> w instanceof Stage && w.isFocused()).findFirst().ifPresent(alert::initOwner);
        alert.setHeaderText(title);
        alert.getDialogPane().setMinHeight(javafx.scene.layout.Region.USE_PREF_SIZE);
        return alert.showAndWait().filter(b -> b == yes).isPresent();
    }
}
