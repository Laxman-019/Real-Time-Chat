import { api } from "./axios";

export const fetchBlocks = () => api.get("/auth/blocks/").then((r) => r.data);

export const blockUser = (userId) =>
  api.post("/auth/blocks/", { user_id: userId }).then((r) => r.data);

export const unblockUser = (userId) => api.delete(`/auth/blocks/${userId}/`);