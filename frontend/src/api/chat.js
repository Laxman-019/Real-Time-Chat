import { api } from "./axios";

export const fetchRooms = () => api.get("/chat/rooms/").then((r) => r.data);

export const fetchUsers = () => api.get("/auth/users/").then((r) => r.data);

export const startPrivateChat = (userId) =>
  api.post("/chat/rooms/private/", { user_id: userId }).then((r) => r.data);

export const createGroup = (name, memberIds) =>
  api.post("/chat/rooms/", { name, member_ids: memberIds }).then((r) => r.data);


export const fetchMessages = (roomId, page = 1) =>
  api
    .get(`/chat/rooms/${roomId}/messages/`, { params: { page } })
    .then((r) => r.data);


export const fetchRoom = (roomId) =>
  api.get(`/chat/rooms/${roomId}/`).then((r) => r.data);

export const markRead = (roomId, lastReadId) =>
  api.post(`/chat/rooms/${roomId}/read/`, { last_read_id: lastReadId }).then((r) => r.data);

export const deleteMessage = (messageId) => api.delete(`/chat/messages/${messageId}/`);

export const editMessage = (messageId, text) =>
  api.patch(`/chat/messages/${messageId}/`, { text }).then((r) => r.data);