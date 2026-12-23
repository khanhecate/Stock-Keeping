package com.inventory.util;

import java.io.IOException;
import java.util.function.BooleanSupplier;
import java.util.function.Consumer;
import javafx.fxml.FXMLLoader;
import javafx.scene.Node;
import javafx.scene.Parent;
import javafx.scene.layout.StackPane;

/** Memuat halaman FXML ke area konten dashboard dari controller mana pun. */
public final class Navigator {

    static {
        // Mengolah gambar atau PDF (AWT) di macOS bisa mengosongkan class loader thread tampilan, lalu semua halaman gagal dimuat
        FXMLLoader.setDefaultClassLoader(Navigator.class.getClassLoader());
    }

    private static StackPane contentArea;

    private static Consumer<String> onShow = path -> { };

    /** Diisi halaman yang belum boleh ditinggalkan; mengembalikan true bila pengguna tetap mau pergi. */
    private static BooleanSupplier leaveGuard;

    private Navigator() { }

    public static void setContentArea(StackPane area) {
        contentArea = area;
    }

    /** Diberi tahu tiap halaman berganti, untuk judul dan menu aktif. */
    public static void setOnShow(Consumer<String> listener) {
        onShow = listener;
    }

    public static void setLeaveGuard(BooleanSupplier guard) {
        leaveGuard = guard;
    }

    /** Panggil sebelum pindah halaman, logout, atau menutup aplikasi. */
    public static boolean confirmLeave() {
        if (leaveGuard != null && !leaveGuard.getAsBoolean()) return false;
        leaveGuard = null;
        return true;
    }

    public static <T> void show(String fxmlPath, Consumer<T> onLoaded) {
        if (!confirmLeave()) return;
        try {
            FXMLLoader loader = new FXMLLoader(Navigator.class.getResource(fxmlPath));
            Parent root = loader.load();
            if (onLoaded != null) {
                onLoaded.accept(loader.getController());
            }
            contentArea.getChildren().setAll(root);
            onShow.accept(fxmlPath);
        } catch (IOException e) {
            System.err.println("Gagal memuat halaman: " + fxmlPath);
            e.printStackTrace();
        }
    }

    /** Tampilkan pesan sebagai pengganti halaman yang belum bisa dibuka. */
    public static void showNotice(String fxmlPath, Node notice) {
        if (!confirmLeave()) return;
        contentArea.getChildren().setAll(notice);
        onShow.accept(fxmlPath);
    }

    public static void show(String fxmlPath) {
        show(fxmlPath, null);
    }
}
