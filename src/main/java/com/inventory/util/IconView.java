package com.inventory.util;

import javafx.scene.Group;
import javafx.scene.paint.Color;
import javafx.scene.shape.Rectangle;
import javafx.scene.shape.SVGPath;
import javafx.scene.shape.StrokeLineCap;
import javafx.scene.shape.StrokeLineJoin;
import javafx.scene.transform.Scale;

/**
 * Ikon vektor sebagai node JavaFX. Bisa dipakai langsung di FXML:
 * <pre>&lt;graphic&gt;&lt;IconView name="printer" color="#ffffff" /&gt;&lt;/graphic&gt;</pre>
 * atau di kode: {@code button.setGraphic(new IconView("printer", 18, "#ffffff"))}.
 */
public class IconView extends Group {

    private final SVGPath path = new SVGPath();
    private final Rectangle box = new Rectangle();
    private final Scale scale = new Scale(1, 1, 0, 0);

    private String name = "";
    private double size = 18;
    private Color color = Color.web("#a9a9a9");

    public IconView() {
        box.setFill(Color.TRANSPARENT);
        path.setFill(Color.TRANSPARENT);
        path.setStrokeWidth(2);
        path.setStrokeLineCap(StrokeLineCap.ROUND);
        path.setStrokeLineJoin(StrokeLineJoin.ROUND);
        path.getTransforms().add(scale);
        getChildren().addAll(box, path);
        setMouseTransparent(true);
        refresh();
    }

    public IconView(String name, double size, String color) {
        this();
        this.name = name;
        this.size = size;
        this.color = Color.web(color);
        refresh();
    }

    private void refresh() {
        path.setContent(Icons.path(name));
        path.setStroke(color);
        double factor = size / 24.0;
        scale.setX(factor);
        scale.setY(factor);
        box.setWidth(size);
        box.setHeight(size);
    }

    public String getName() { return name; }
    public void setName(String name) { this.name = name; refresh(); }

    public double getSize() { return size; }
    public void setSize(double size) { this.size = size; refresh(); }

    public String getColor() { return color.toString(); }
    public void setColor(String color) { this.color = Color.web(color); refresh(); }
}
