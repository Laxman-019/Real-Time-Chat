import { api } from "./axios";

export const fetchProfile = () => api.get("/auth/profile/").then((r) => r.data);

export const saveProfile = ({ displayName, bio, avatarFile, removeAvatar }) => {
  const form = new FormData();
  form.append("display_name", displayName);
  form.append("bio", bio);
  if (avatarFile) form.append("avatar", avatarFile);
  if (removeAvatar) form.append("remove_avatar", "true");
  return api.patch("/auth/profile/", form).then((r) => r.data);
};