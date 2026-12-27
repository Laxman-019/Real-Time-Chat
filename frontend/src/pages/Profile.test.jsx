import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fetchProfile, saveProfile } from "../api/profile";
import Profile from "./Profile";

const { refreshUser } = vi.hoisted(() => ({ refreshUser: vi.fn() }));

vi.mock("../api/profile", () => ({ fetchProfile: vi.fn(), saveProfile: vi.fn() }));
vi.mock("../context/auth", () => ({ useAuth: () => ({ refreshUser }) }));
vi.mock("../api/blocks", () => ({
  fetchBlocks: vi.fn().mockResolvedValue([]),
  unblockUser: vi.fn(),
}));

const profile = {
  id: 1,
  username: "laxman",
  email: "l@example.com",
  display_name: "Laxman",
  bio: "Student",
  avatar_url: null,
};

const renderPage = () =>
  render(
    <MemoryRouter>
      <Profile />
    </MemoryRouter>
  );

describe("Profile page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    URL.createObjectURL = vi.fn(() => "blob:preview");   // jsdom doesn't implement these
    URL.revokeObjectURL = vi.fn();
    fetchProfile.mockResolvedValue(profile);
    saveProfile.mockResolvedValue({ ...profile, display_name: "New Name" });
  });

  it("loads and shows the profile", async () => {
    renderPage();
    expect(await screen.findByDisplayValue("Laxman")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Student")).toBeInTheDocument();
    expect(screen.getByText("@laxman")).toBeInTheDocument();
    expect(screen.getByText("l@example.com")).toBeInTheDocument();
  });

  it("keeps Save disabled until something changes", async () => {
    const user = userEvent.setup();
    renderPage();
    const save = await screen.findByRole("button", { name: "Save changes" });
    expect(save).toBeDisabled();

    await user.type(screen.getByLabelText("Display name"), "x");
    expect(save).toBeEnabled();
  });

  it("saves trimmed text and refreshes the signed-in user", async () => {
    const user = userEvent.setup();
    renderPage();
    const name = await screen.findByLabelText("Display name");
    await user.clear(name);
    await user.type(name, "  New Name ");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() =>
      expect(saveProfile).toHaveBeenCalledWith({
        displayName: "New Name",
        bio: "Student",
        avatarFile: null,
        removeAvatar: false,
      })
    );
    await waitFor(() => expect(refreshUser).toHaveBeenCalled());
    expect(await screen.findByText("Profile saved")).toBeInTheDocument();
  });

  it("rejects a photo of the wrong type", async () => {
    const user = userEvent.setup({ applyAccept: false });
    const { container } = renderPage();
    await screen.findByLabelText("Display name");

    const input = container.querySelector('input[type="file"]');
    await user.upload(input, new File(["x"], "notes.txt", { type: "text/plain" }));
    expect(await screen.findByText("Only JPG, PNG and WebP photos are allowed.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
  });

  it("rejects a photo over 2 MB", async () => {
    const user = userEvent.setup();
    const { container } = renderPage();
    await screen.findByLabelText("Display name");

    const big = new File([new Uint8Array(2 * 1024 * 1024 + 1)], "big.png", { type: "image/png" });
    await user.upload(container.querySelector('input[type="file"]'), big);
    expect(await screen.findByText("Photo is too large (max 2 MB).")).toBeInTheDocument();
  });

  it("previews a valid photo and sends it on save", async () => {
    const user = userEvent.setup();
    const { container } = renderPage();
    await screen.findByLabelText("Display name");

    const photo = new File(["img"], "me.png", { type: "image/png" });
    await user.upload(container.querySelector('input[type="file"]'), photo);
    expect(screen.getByRole("button", { name: "Remove photo" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(saveProfile).toHaveBeenCalledWith(
        expect.objectContaining({ avatarFile: photo, removeAvatar: false })
      )
    );
  });

  it("asks the server to delete the saved photo when it is removed", async () => {
    fetchProfile.mockResolvedValue({ ...profile, avatar_url: "/media/avatars/a.png" });
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Remove photo" }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(saveProfile).toHaveBeenCalledWith(
        expect.objectContaining({ avatarFile: null, removeAvatar: true })
      )
    );
  });
});