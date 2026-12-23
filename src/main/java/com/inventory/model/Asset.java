package com.inventory.model;

public class Asset {
    
    private int id;
    private String barcodeCode;
    private String name;
    private int categoryId;
    private String categoryName; 
    private int supplierId;
    private String supplierName; 
    private String specification;
    private String status;
    private int quantity;
    private String unit;
    private String categoryType;
    private String createdAt;
    private Integer locationId;
    private String places = "-";
    private com.fasterxml.jackson.databind.JsonNode source;

    public Asset() {}

    public int getId() { return id; }
    public void setId(int id) { this.id = id; }

    public String getBarcodeCode() { return barcodeCode; }
    public void setBarcodeCode(String barcodeCode) { this.barcodeCode = barcodeCode; }

    public String getName() { return name; }
    public void setName(String name) { this.name = name; }

    public int getCategoryId() { return categoryId; }
    public void setCategoryId(int categoryId) { this.categoryId = categoryId; }

    public String getCategoryName() { return categoryName; }
    public void setCategoryName(String categoryName) { this.categoryName = categoryName; }

    public int getSupplierId() { return supplierId; }
    public void setSupplierId(int supplierId) { this.supplierId = supplierId; }

    public String getSupplierName() { return supplierName; }
    public void setSupplierName(String supplierName) { this.supplierName = supplierName; }

    public String getSpecification() { return specification; }
    public void setSpecification(String specification) { this.specification = specification; }

    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }

    /** Lokasi utama barang. */
    public Integer getLocationId() { return locationId; }
    public void setLocationId(Integer locationId) { this.locationId = locationId; }

    /** Jumlah dengan satuannya, untuk tabel. */
    public String getStock() { return quantity + " " + (unit == null ? "" : unit); }

    /** Rincian stok per lokasi, siap ditampilkan. */
    public String getPlaces() { return places; }

    /** Data asli dari server, dengan stok per lokasi. */
    public com.fasterxml.jackson.databind.JsonNode getSource() { return source; }

    public static Asset from(com.fasterxml.jackson.databind.JsonNode r) {
        Asset a = new Asset();
        a.source = r;
        a.id = r.path("asset_id").asInt();
        a.barcodeCode = text(r, "barcode_code", "");
        a.name = r.path("name").asText();
        a.categoryId = r.path("category_id").asInt();
        a.categoryName = text(r, "category_name", "-");
        a.supplierId = r.path("supplier_id").asInt();
        a.supplierName = text(r, "supplier_name", "-");
        a.specification = text(r, "specification", "");
        a.status = text(r, "status", "");
        a.quantity = r.path("quantity").asInt();
        a.unit = text(r, "unit", "pcs");
        a.locationId = r.path("location_id").isNumber() ? r.path("location_id").asInt() : null;
        a.places = com.inventory.util.Stock.summary(r);
        return a;
    }

    private static String text(com.fasterxml.jackson.databind.JsonNode r, String key, String none) {
        return r.path(key).isTextual() ? r.path(key).asText() : none;
    }

    public int getQuantity() { return quantity; }
    public void setQuantity(int quantity) { this.quantity = quantity; }

    public String getUnit() { return unit; }
    public void setUnit(String unit) { this.unit = unit; }

    public String getCategoryType() { return categoryType; }
    public void setCategoryType(String categoryType) { this.categoryType = categoryType; }

    public String getCreatedAt() { return createdAt; }
    public void setCreatedAt(String createdAt) { this.createdAt = createdAt; }
}