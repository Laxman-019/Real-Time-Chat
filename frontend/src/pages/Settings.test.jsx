import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { changePassword, deleteAccount } from "../api/account";
import Settings from "./Settings";

const { logout } = vi.hoisted(() => ({ logout: vi.fn() }));

vi.mock("../api/account", () => ({ changePassword: vi.fn(), deleteAccount: vi.fn() }));
vi.mock("../context/auth", () => ({
  useAuth: () => ({ user: { username: "laxman" }, logout }),
}));

const renderPage = () =>
  render(
    <MemoryRouter initialEntries={["/settings"]}>
      <Routes>
        <Route path="/settings" element={<Settings />} />
        <Route path="/login" element={<p>Login page</p>} />
      </Routes>
    </MemoryRouter>
  );

async function fillPasswords(user, { current = "old-pass-1", next = "new-pass-22", confirm = next } = {}) {
  await user.type(screen.getByLabelText("Current password"), current);
  await user.type(screen.getByLabelText("New password"), next);
  await user.type(screen.getByLabelText("Confirm new password"), confirm);
}

describe("Settings page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    delete document.documentElement.dataset.theme;
    changePassword.mockResolvedValue({});
    deleteAccount.mockResolvedValue({});
  });

  it("shows the saved theme and switches it", async () => {
    localStorage.setItem("chat:theme", "light");
    const user = userEvent.setup();
    renderPage();
    expect(screen.getByRole("radio", { name: "Light" })).toBeChecked();

    await user.click(screen.getByRole("radio", { name: "Dark" }));
    expect(screen.getByRole("radio", { name: "Dark" })).toBeChecked();
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(localStorage.getItem("chat:theme")).toBe("dark");
  });

  it("keeps the change-password button disabled until every field is filled", async () => {
    const user = userEvent.setup();
    renderPage();
    const button = screen.getByRole("button", { name: "Change password" });
    expect(button).toBeDisabled();

    await fillPasswords(user);
    expect(button).toBeEnabled();
  });

  it("rejects mismatched new passwords without calling the server", async () => {
    const user = userEvent.setup();
    renderPage();
    await fillPasswords(user, { next: "new-pass-22", confirm: "different-33" });
    await user.click(screen.getByRole("button", { name: "Change password" }));

    expect(screen.getByText("The new passwords don't match.")).toBeInTheDocument();
    expect(changePassword).not.toHaveBeenCalled();
  });

  it("rejects reusing the current password", async () => {
    const user = userEvent.setup();
    renderPage();
    await fillPasswords(user, { current: "same-pass-1", next: "same-pass-1" });
    await user.click(screen.getByRole("button", { name: "Change password" }));

    expect(
      screen.getByText("Choose a password different from your current one.")
    ).toBeInTheDocument();
    expect(changePassword).not.toHaveBeenCalled();
  });

  it("changes the password and clears the form", async () => {
    const user = userEvent.setup();
    renderPage();
    await fillPasswords(user);
    await user.click(screen.getByRole("button", { name: "Change password" }));

    await waitFor(() => expect(changePassword).toHaveBeenCalledWith("old-pass-1", "new-pass-22"));
    expect(await screen.findByText("Password changed.")).toBeInTheDocument();
    expect(screen.getByLabelText("Current password")).toHaveValue("");
    expect(screen.getByLabelText("New password")).toHaveValue("");
  });

  it("shows the server's explanation when the password is refused", async () => {
    changePassword.mockRejectedValue({
      response: { data: { new_password: ["This password is too common."] } },
    });
    const user = userEvent.setup();
    renderPage();
    await fillPasswords(user);
    await user.click(screen.getByRole("button", { name: "Change password" }));

    expect(await screen.findByText("This password is too common.")).toBeInTheDocument();
    expect(screen.queryByText("Password changed.")).toBeNull();
  });

  it("shows a wrong current password", async () => {
    changePassword.mockRejectedValue({
      response: { data: { detail: "Your current password is incorrect." } },
    });
    const user = userEvent.setup();
    renderPage();
    await fillPasswords(user);
    await user.click(screen.getByRole("button", { name: "Change password" }));

    expect(await screen.findByText("Your current password is incorrect.")).toBeInTheDocument();
  });

  it("hides the delete form until it is asked for, and needs the username and password", async () => {
    const user = userEvent.setup();
    renderPage();
    expect(screen.queryByLabelText("Confirm with your password")).toBeNull();

    await user.click(screen.getByRole("button", { name: "Delete my account…" }));
    const confirmButton = screen.getByRole("button", { name: "Delete account permanently" });
    expect(confirmButton).toBeDisabled();

    await user.type(screen.getByLabelText(/Type your username/), "laxm");
    await user.type(screen.getByLabelText("Confirm with your password"), "secret");
    expect(confirmButton).toBeDisabled();   // the username is not complete yet

    await user.type(screen.getByLabelText(/Type your username/), "an");
    expect(confirmButton).toBeEnabled();
  });

  it("can back out of deleting", async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole("button", { name: "Delete my account…" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Delete my account…" })).toBeInTheDocument();
  });

  it("deletes the account, signs out and goes to the login page", async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole("button", { name: "Delete my account…" }));
    await user.type(screen.getByLabelText(/Type your username/), "laxman");
    await user.type(screen.getByLabelText("Confirm with your password"), "secret");
    await user.click(screen.getByRole("button", { name: "Delete account permanently" }));

    await waitFor(() => expect(deleteAccount).toHaveBeenCalledWith("secret"));
    expect(logout).toHaveBeenCalled();
    expect(await screen.findByText("Login page")).toBeInTheDocument();
  });

  it("stays signed in and shows the error when deleting fails", async () => {
    deleteAccount.mockRejectedValue({
      response: { data: { detail: "Your password is incorrect." } },
    });
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole("button", { name: "Delete my account…" }));
    await user.type(screen.getByLabelText(/Type your username/), "laxman");
    await user.type(screen.getByLabelText("Confirm with your password"), "wrong");
    await user.click(screen.getByRole("button", { name: "Delete account permanently" }));

    expect(await screen.findByText("Your password is incorrect.")).toBeInTheDocument();
    expect(logout).not.toHaveBeenCalled();
    expect(screen.queryByText("Login page")).toBeNull();
  });
});