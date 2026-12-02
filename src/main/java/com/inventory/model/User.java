package com.inventory.model;

public class User {
    private int userId;
    private String username;
    private String password;
    private String name;
    private String role;
    private boolean isActive;
    private Integer accessId;
    private String divisi;
    private String level;
    private String createdAt;

    // Getter dan Setter
    public int getUserId() { return userId; }
    public void setUserId(int userId) { this.userId = userId; }

    public String getUsername() { return username; }
    public void setUsername(String username) { this.username = username; }

    public String getPassword() { return password; }
    public void setPassword(String password) { this.password = password; }

    public String getName() { return name; }
    public void setName(String name) { this.name = name; }

    public String getRole() { return role; }
    public void setRole(String role) { this.role = role; }

    public boolean isActive() { return isActive; }
    public void setActive(boolean active) { isActive = active; }

    public Integer getAccessId() { return accessId; }
    public void setAccessId(Integer accessId) { this.accessId = accessId; }

    public String getDivisi() { return divisi; }
    public void setDivisi(String divisi) { this.divisi = divisi; }

    public String getLevel() { return level; }
    public void setLevel(String level) { this.level = level; }

    public String getCreatedAt() { return createdAt; }
    public void setCreatedAt(String createdAt) { this.createdAt = createdAt; }

    /** Teks status untuk tabel. */
    public String getStatusText() { return isActive ? "Aktif" : "Nonaktif"; }

    /** Divisi dan level, mis. "HR & GA (Staff)". */
    public String getDivisiLevel() {
        if (divisi == null || divisi.isEmpty()) return role == null ? "-" : role;
        return divisi + (level == null || level.isEmpty() ? "" : " (" + level + ")");
    }
}
