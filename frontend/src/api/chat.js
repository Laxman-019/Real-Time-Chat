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

export const uploadAttachment = (
  roomId, file, text = "", onProgress, replyTo = null, duration = null
) => {
  const form = new FormData();
  form.append("file", file);
  if (text) form.append("text", text);
  if (replyTo) form.append("reply_to", replyTo);
  if (duration) form.append("duration", Math.round(duration));
  return api
    .post(`/chat/rooms/${roomId}/upload/`, form, {
      onUploadProgress: (e) => {
        if (e.total) onProgress?.(Math.round((e.loaded * 100) / e.total));
      },
    })
    .then((r) => r.data);
};

export const fetchSettings = () => api.get("/auth/settings/").then((r) => r.data);

export const updateSettings = (patch) =>
  api.patch("/auth/settings/", patch).then((r) => r.data);

export const reactToMessage = (messageId, emoji) =>
  api.post(`/chat/messages/${messageId}/react/`, { emoji }).then((r) => r.data);

export const renameGroup = (roomId, name) =>
  api.patch(`/chat/rooms/${roomId}/rename/`, { name }).then((r) => r.data);

export const addGroupMembers = (roomId, userIds) =>
  api.post(`/chat/rooms/${roomId}/members/`, { user_ids: userIds }).then((r) => r.data);

export const removeGroupMember = (roomId, userId) =>
  api.delete(`/chat/rooms/${roomId}/members/${userId}/`).then((r) => r.data);

export const leaveGroup = (roomId) => api.post(`/chat/rooms/${roomId}/leave/`);

export const searchMessages = (roomId, q) =>
  api.get(`/chat/rooms/${roomId}/search/`, { params: { q } }).then((r) => r.data);

export const searchAllMessages = (q) =>
  api.get("/chat/search/", { params: { q } }).then((r) => r.data);

export const muteRoom = (roomId, muted) =>
  api.post(`/chat/rooms/${roomId}/mute/`, { muted }).then((r) => r.data);

export const forwardMessage = (messageId, roomIds) =>
  api.post(`/chat/messages/${messageId}/forward/`, { room_ids: roomIds }).then((r) => r.data);

export const pinRoom = (roomId, pinned) =>
  api.post(`/chat/rooms/${roomId}/pin/`, { pinned }).then((r) => r.data);

export const archiveRoom = (roomId, archived) =>
  api.post(`/chat/rooms/${roomId}/archive/`, { archived }).then((r) => r.data);

export const fetchPins = (roomId) =>
  api.get(`/chat/rooms/${roomId}/pins/`).then((r) => r.data);

export const pinMessage = (messageId, pinned) =>
  api.post(`/chat/messages/${messageId}/pin/`, { pinned }).then((r) => r.data);

export const fetchStars = () => api.get("/chat/stars/").then((r) => r.data);

export const starMessage = (messageId, starred) =>
  api.post(`/chat/messages/${messageId}/star/`, { starred }).then((r) => r.data);