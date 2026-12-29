import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import Sidebar from "./Sidebar";

describe("Sidebar settings button", () => {
  it("opens the settings page", async () => {
    const user = userEvent.setup();
    const onOpenSettings = vi.fn();
    render(
      <Sidebar
        rooms={[]}
        activeId={null}
        loading={false}
        user={{ id: 1, username: "me" }}
        onlineIds={new Set()}
        permission="granted"
        muted={false}
        receipts
        notice=""
        onSelect={vi.fn()}
        onNewChat={vi.fn()}
        onLogout={vi.fn()}
        onEnableNotifications={vi.fn()}
        onToggleMute={vi.fn()}
        onToggleReceipts={vi.fn()}
        onTogglePin={vi.fn()}
        onOpenProfile={vi.fn()}
        onOpenSettings={onOpenSettings}
      />
    );

    await user.click(screen.getByRole("button", { name: "Settings" }));
    expect(onOpenSettings).toHaveBeenCalled();
  });
});