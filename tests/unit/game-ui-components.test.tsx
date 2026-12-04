import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";

function SmokeControl() {
  const [clicked, setClicked] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setClicked(true)}>
        Rock
      </button>
      <div role="status" aria-live="polite">
        {clicked ? "Round ready" : "Choose a move"}
      </div>
    </>
  );
}

describe("React component test tooling smoke test", () => {
  it("renders, supports keyboard interaction, and exposes a live result", async () => {
    const user = userEvent.setup();
    render(<SmokeControl />);

    const button = screen.getByRole("button", { name: "Rock" });
    expect(button).toBeEnabled();
    expect(screen.getByRole("status")).toHaveTextContent("Choose a move");

    button.focus();
    await user.keyboard("{Enter}");

    expect(screen.getByRole("status")).toHaveTextContent("Round ready");
  });
});
