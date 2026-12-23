-- Menghapus modul Ruang Rapat dan Booking Ruang Rapat, yang tidak dipakai PT Nusantara Pratama Baja.
-- PERINGATAN: tabel ruang dan semua booking di dalamnya hilang permanen. Backup dulu:
--   mariadb-dump --databases inventory_db > backup.sql
-- TIDAK dijalankan otomatis oleh server. Jalankan manual. Aman diulang.
DROP TABLE IF EXISTS meeting_bookings;
DROP TABLE IF EXISTS meeting_rooms;

DELETE FROM module_settings WHERE module_key IN ('sub_room', 'sub_booking', 'sub_report_booking');

UPDATE access_roles SET permissions =
    REGEXP_REPLACE(REGEXP_REPLACE(permissions,
        ',\\s*"(sub_room|sub_booking|sub_report_booking)"', ''),
        '"(sub_room|sub_booking|sub_report_booking)"\\s*,?\\s*', '')
WHERE permissions REGEXP '"(sub_room|sub_booking|sub_report_booking)"';

DELETE FROM department_permissions WHERE menu_key IN ('rooms', 'bookings');
