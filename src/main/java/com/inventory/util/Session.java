package com.inventory.util;

import com.inventory.model.User;
import java.util.HashSet;
import java.util.Set;

/** Pengguna yang sedang login beserta izin modulnya. */
public final class Session {

    private static User user;
    private static Set<String> permissions = new HashSet<>();

    private Session() { }

    public static void start(User loggedIn, Set<String> perms) {
        user = loggedIn;
        permissions = perms == null ? new HashSet<>() : new HashSet<>(perms);
    }

    public static void clear() {
        user = null;
        permissions = new HashSet<>();
    }

    public static User getUser() { return user; }

    public static boolean can(String key) {
        return permissions.contains(key);
    }

    /** Administrator atau divisi Information Technology memegang semua izin. */
    public static boolean isSuperAdmin(User u) {
        if (u == null) return false;
        String level = u.getLevel() == null ? "" : u.getLevel();
        String divisi = u.getDivisi() == null ? "" : u.getDivisi().toLowerCase();
        String role = u.getRole() == null ? "" : u.getRole();
        return level.equalsIgnoreCase("Administrator") || divisi.contains("information technology")
                || role.equalsIgnoreCase("Administrator") || role.equalsIgnoreCase("Admin");
    }
}
