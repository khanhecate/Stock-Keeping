package com.inventory.model;

/** Penerimaan barang (barang masuk). */
public class Inbound {
    private int inboundId;
    private int assetId;
    private String assetName;
    private String barcodeCode;
    private Integer supplierId;
    private String supplierName;
    private int quantity;
    private String inboundDate;
    private String docNumber;
    private String notes;
    private String receivedBy;

    public int getInboundId() { return inboundId; }
    public void setInboundId(int inboundId) { this.inboundId = inboundId; }

    public int getAssetId() { return assetId; }
    public void setAssetId(int assetId) { this.assetId = assetId; }

    public String getAssetName() { return assetName; }
    public void setAssetName(String assetName) { this.assetName = assetName; }

    public String getBarcodeCode() { return barcodeCode; }
    public void setBarcodeCode(String barcodeCode) { this.barcodeCode = barcodeCode; }

    public Integer getSupplierId() { return supplierId; }
    public void setSupplierId(Integer supplierId) { this.supplierId = supplierId; }

    public String getSupplierName() { return supplierName; }
    public void setSupplierName(String supplierName) { this.supplierName = supplierName; }

    public int getQuantity() { return quantity; }
    public void setQuantity(int quantity) { this.quantity = quantity; }

    public String getInboundDate() { return inboundDate; }
    public void setInboundDate(String inboundDate) { this.inboundDate = inboundDate; }

    public String getDocNumber() { return docNumber; }
    public void setDocNumber(String docNumber) { this.docNumber = docNumber; }

    public String getNotes() { return notes; }
    public void setNotes(String notes) { this.notes = notes; }

    public String getReceivedBy() { return receivedBy; }
    public void setReceivedBy(String receivedBy) { this.receivedBy = receivedBy; }
}
