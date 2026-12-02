package com.inventory.model;

import java.util.ArrayList;
import java.util.List;

/** Hak akses per divisi: daftar kunci modul yang diizinkan. */
public class AccessRole {
    private int accessId;
    private String divisi;
    private String level;
    private List<String> permissions = new ArrayList<>();
    private int userCount;

    public int getAccessId() { return accessId; }
    public void setAccessId(int accessId) { this.accessId = accessId; }

    public String getDivisi() { return divisi; }
    public void setDivisi(String divisi) { this.divisi = divisi; }

    public String getLevel() { return level; }
    public void setLevel(String level) { this.level = level; }

    public List<String> getPermissions() { return permissions; }
    public void setPermissions(List<String> permissions) { this.permissions = permissions; }

    public int getUserCount() { return userCount; }
    public void setUserCount(int userCount) { this.userCount = userCount; }

    /** Teks untuk daftar pilihan. */
    @Override
    public String toString() { return divisi + " (" + level + ")"; }
}
