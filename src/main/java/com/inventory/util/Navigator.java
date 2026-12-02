package com.inventory.util;

import java.io.IOException;
import java.util.function.Consumer;
import javafx.fxml.FXMLLoader;
import javafx.scene.Parent;
import javafx.scene.layout.StackPane;

/** Memuat halaman FXML ke area konten dashboard dari controller mana pun. */
public final class Navigator {

    private static StackPane contentArea;

    private Navigator() { }

    public static void setContentArea(StackPane area) {
        contentArea = area;
    }

    public static <T> void show(String fxmlPath, Consumer<T> onLoaded) {
        try {
            FXMLLoader loader = new FXMLLoader(Navigator.class.getResource(fxmlPath));
            Parent root = loader.load();
            if (onLoaded != null) {
                onLoaded.accept(loader.getController());
            }
            contentArea.getChildren().setAll(root);
        } catch (IOException e) {
            System.err.println("Gagal memuat halaman: " + fxmlPath);
            e.printStackTrace();
        }
    }

    public static void show(String fxmlPath) {
        show(fxmlPath, null);
    }
}
