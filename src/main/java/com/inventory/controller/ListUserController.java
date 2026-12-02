package com.inventory.controller;

import com.inventory.dao.UserDAO;
import com.inventory.model.User;
import com.inventory.util.Navigator;
import com.inventory.util.Session;
import javafx.fxml.FXML;
import javafx.scene.control.*;
import javafx.scene.control.cell.PropertyValueFactory;

public class ListUserController {

    @FXML private TextField txtSearch;
    @FXML private Button btnEdit, btnToggle;
    @FXML private TableView<User> tableUser;
    @FXML private TableColumn<User, String> colUsername, colName, colDivisi, colStatus, colCreated;

    private final UserDAO userDao = new UserDAO();

    @FXML
    public void initialize() {
        tableUser.setColumnResizePolicy(TableView.CONSTRAINED_RESIZE_POLICY);
        colUsername.setCellValueFactory(new PropertyValueFactory<>("username"));
        colName.setCellValueFactory(new PropertyValueFactory<>("name"));
        colDivisi.setCellValueFactory(new PropertyValueFactory<>("divisiLevel"));
        colStatus.setCellValueFactory(new PropertyValueFactory<>("statusText"));
        colCreated.setCellValueFactory(new PropertyValueFactory<>("createdAt"));

        load("");
        txtSearch.textProperty().addListener((obs, o, n) -> load(n));
        tableUser.getSelectionModel().selectedItemProperty().addListener((obs, o, n) -> {
            btnEdit.setDisable(n == null);
            btnToggle.setDisable(n == null);
            if (n != null) btnToggle.setText(n.isActive() ? "Nonaktifkan" : "Aktifkan");
        });
    }

    private void load(String keyword) {
        tableUser.getItems().setAll(userDao.search(keyword == null ? "" : keyword));
    }

    @FXML
    private void handleEdit() {
        User selected = tableUser.getSelectionModel().getSelectedItem();
        if (selected == null) return;
        Navigator.<RegisterUserController>show("/fxml/RegisterUser.fxml", c -> c.editUser(selected));
    }

    @FXML
    private void handleToggleActive() {
        User selected = tableUser.getSelectionModel().getSelectedItem();
        if (selected == null) return;

        boolean activate = !selected.isActive();
        if (!activate) {
            if (selected.getUserId() == 1) {
                new Alert(Alert.AlertType.WARNING, "User Administrator utama tidak boleh dinonaktifkan!").showAndWait();
                return;
            }
            if (Session.getUser() != null && Session.getUser().getUserId() == selected.getUserId()) {
                new Alert(Alert.AlertType.WARNING, "Anda tidak bisa menonaktifkan akun yang sedang dipakai.").showAndWait();
                return;
            }
        }

        Alert confirm = new Alert(Alert.AlertType.CONFIRMATION,
                (activate ? "Aktifkan" : "Nonaktifkan") + " pengguna '" + selected.getUsername() + "'?");
        confirm.setHeaderText(null);
        if (confirm.showAndWait().filter(b -> b == ButtonType.OK).isPresent()) {
            if (userDao.setActive(selected.getUserId(), activate)) {
                load(txtSearch.getText());
            } else {
                new Alert(Alert.AlertType.ERROR, "Gagal mengubah status pengguna.").showAndWait();
            }
        }
    }
}
