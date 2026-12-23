package com.inventory.view;

import com.inventory.util.IconView;
import com.inventory.util.Ui;
import javafx.scene.control.Button;
import javafx.scene.control.Label;
import javafx.scene.layout.HBox;
import javafx.scene.layout.Priority;

/** Pesan di dalam halaman, dengan satu tombol tindakan bila perlu. */
public class Banner extends HBox {

    private final Label text = new Label();
    private final Button action = new Button();

    public Banner() {
        getStyleClass().add("banner");
        text.setWrapText(true);
        text.setMaxWidth(Double.MAX_VALUE);
        text.setMinHeight(USE_PREF_SIZE);
        HBox.setHgrow(text, Priority.ALWAYS);
        action.getStyleClass().add("btn-secondary");
        action.setMinWidth(USE_PREF_SIZE);
        Ui.show(this, false);
    }

    public void success(String message) { display("banner-success", "circle-check", "#047857", message, null, null); }

    public void success(String message, String actionText, Runnable onAction) {
        display("banner-success", "circle-check", "#047857", message, actionText, onAction);
    }

    public void info(String message) { display("banner-info", "server-off", "#92400e", message, null, null); }

    public void warn(String message, String actionText, Runnable onAction) {
        display("banner-info", "triangle-alert", "#92400e", message, actionText, onAction);
    }

    public void error(String message) { display("banner-error", "triangle-alert", "#b91c1c", message, null, null); }

    public void error(String message, String actionText, Runnable onAction) {
        display("banner-error", "triangle-alert", "#b91c1c", message, actionText, onAction);
    }

    public void hide() { Ui.show(this, false); }

    private void display(String style, String icon, String color, String message, String actionText, Runnable onAction) {
        getStyleClass().removeAll("banner-success", "banner-error", "banner-info");
        getStyleClass().add(style);
        text.setText(message);
        getChildren().setAll(new IconView(icon, 18, color), text);
        if (actionText != null) {
            action.setText(actionText);
            action.setOnAction(e -> onAction.run());
            getChildren().add(action);
        }
        Ui.show(this, true);
    }
}
