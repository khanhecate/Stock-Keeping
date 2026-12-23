package com.inventory.view;

import com.inventory.offline.Branding;
import javafx.beans.value.ChangeListener;
import javafx.beans.value.WeakChangeListener;
import javafx.scene.image.ImageView;
import javafx.scene.layout.StackPane;

/** Logo PT di atas latar gelap atau putih sesuai Pengaturan Aplikasi. Ikut berubah saat logonya diganti. */
public class LogoTile extends StackPane {

    private final ImageView image = new ImageView();
    private final ChangeListener<Branding.Info> listener = (o, before, now) -> show(now);

    public LogoTile() {
        getStyleClass().add("logo-tile");
        image.setPreserveRatio(true);
        image.setSmooth(true);
        getChildren().add(image);
        setSize(38);
        Branding.infoProperty().addListener(new WeakChangeListener<>(listener));
        show(Branding.get());
    }

    private void show(Branding.Info info) {
        image.setImage(info.logo());
        getStyleClass().remove("light");
        if (info.lightTile()) getStyleClass().add("light");
    }

    public double getSize() { return getPrefWidth(); }

    public void setSize(double size) {
        setMinSize(size, size);
        setPrefSize(size, size);
        setMaxSize(size, size);
        image.setFitWidth(size * 0.74);
        image.setFitHeight(size * 0.74);
    }
}
