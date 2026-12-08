import { Box } from "ink";
import { render } from "ink-testing-library";
import { createElement, useState } from "react";
import { describe, expect, it } from "vitest";
import { TextField } from "../src/ui/text-field.js";

/** A controlled wrapper, because TextField itself holds no value state. */
function Harness({
  onChange,
  onSubmit,
}: {
  onChange(value: string): void;
  onSubmit(value: string): void;
}) {
  const [value, setValue] = useState("");
  return createElement(
    Box,
    null,
    createElement(TextField, {
      value,
      onChange: (next: string) => {
        setValue(next);
        onChange(next);
      },
      onSubmit,
      active: true,
      width: 40,
      placeholder: "search",
    }),
  );
}

async function settle(ms = 20): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

describe("TextField", () => {
  it("accepts a burst of characters (paste) without losing any", async () => {
    const seen: string[] = [];
    const app = render(
      createElement(Harness, { onChange: (value: string) => seen.push(value), onSubmit: () => undefined }),
    );
    await settle(10);

    // A paste arrives as one write before React can re-render; every character
    // must still land (this used to keep only the last one).
    app.stdin.write("interstellar");
    await settle();

    expect(seen.at(-1)).toBe("interstellar");
    app.unmount();
  });

  it("submits the typed value", async () => {
    let submitted: string | undefined;
    const app = render(
      createElement(Harness, {
        onChange: () => undefined,
        onSubmit: (value: string) => {
          submitted = value;
        },
      }),
    );
    await settle(10);

    app.stdin.write("dune");
    await settle(10);
    app.stdin.write("\r");
    await settle(10);

    expect(submitted).toBe("dune");
    app.unmount();
  });

  it("removes the last character on backspace", async () => {
    const seen: string[] = [];
    const app = render(
      createElement(Harness, { onChange: (value: string) => seen.push(value), onSubmit: () => undefined }),
    );
    await settle(10);

    app.stdin.write("dune");
    await settle(10);
    app.stdin.write("\u007f");
    await settle(10);

    expect(seen.at(-1)).toBe("dun");
    app.unmount();
  });
});
