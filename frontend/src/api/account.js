import { api } from "./axios";

export const changePassword = (currentPassword, newPassword) =>
  api
    .post("/auth/password/", { current_password: currentPassword, new_password: newPassword })
    .then((r) => r.data);

export const deleteAccount = (password) => api.delete("/auth/account/", { data: { password } });