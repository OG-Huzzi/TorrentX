import { Text, useInput } from "ink";
import { useEffect, useRef, useState } from "react";
import { TUI_COLOR } from "./tui-theme.js";

interface TextFieldProps {
  value: string;
  onChange(value: string): void;
  onSubmit(value: string): void;
  onCancel?: () => void;
  active: boolean;
  width: number;
  placeholder: string;
}

export function TextField({
  value,
  onChange,
  onSubmit,
  onCancel,
  active,
  width,
  placeholder,
}: TextFieldProps) {
  const [cursor, setCursor] = useState(value.length);

  /**
   * The latest value and cursor, readable from the key handler.
   *
   * `useInput` closes over the values of the render it was registered in. A
   * paste (or fast typing) delivers several keys before React re-renders, so
   * every one of those handlers would edit the same stale value and all but
   * the last keystroke would be lost. Keeping a ref makes each keystroke build
   * on the previous one regardless of render timing.
   */
  const valueRef = useRef(value);
  const cursorRef = useRef(cursor);
  valueRef.current = value;
  cursorRef.current = cursor;

  useEffect(() => setCursor((current) => Math.min(current, value.length)), [value]);

  const commit = (next: string, nextCursor: number) => {
    valueRef.current = next;
    cursorRef.current = nextCursor;
    setCursor(nextCursor);
    onChange(next);
  };

  useInput(
    (input, key) => {
      const current = valueRef.current;
      const at = cursorRef.current;

      if (key.return) {
        onSubmit(current);
        return;
      }
      if (key.escape) {
        onCancel?.();
        return;
      }
      if (key.leftArrow || (key.ctrl && input === "b")) {
        setCursor(Math.max(0, at - 1));
        cursorRef.current = Math.max(0, at - 1);
        return;
      }
      if (key.rightArrow || (key.ctrl && input === "f")) {
        const next = Math.min(current.length, at + 1);
        setCursor(next);
        cursorRef.current = next;
        return;
      }
      if (key.ctrl && input === "a") {
        setCursor(0);
        cursorRef.current = 0;
        return;
      }
      if (key.ctrl && input === "e") {
        setCursor(current.length);
        cursorRef.current = current.length;
        return;
      }
      if (key.ctrl && input === "u") {
        commit(current.slice(at), 0);
        return;
      }
      if (key.ctrl && input === "w") {
        const before = current.slice(0, at);
        const start = before.search(/\S+\s*$/);
        if (start >= 0) commit(current.slice(0, start) + current.slice(at), start);
        return;
      }
      if (key.backspace || key.delete) {
        if (at > 0) commit(current.slice(0, at - 1) + current.slice(at), at - 1);
        return;
      }
      if (key.ctrl || key.meta || !input) return;
      // eslint-disable-next-line no-control-regex -- intentionally strips control chars from pasted input
      const printable = input.replace(/[\x00-\x1f\x7f]/g, "");
      if (!printable) return;
      commit(current.slice(0, at) + printable + current.slice(at), at + printable.length);
    },
    { isActive: active },
  );

  if (!value) {
    if (!active) return <Text dimColor>{placeholder}</Text>;
    return (
      <Text>
        <Text inverse>{placeholder.charAt(0) || " "}</Text>
        <Text dimColor>{placeholder.slice(1)}</Text>
      </Text>
    );
  }

  const available = Math.max(4, width);
  const start = Math.max(0, Math.min(cursor - available + 2, value.length - available));
  const visible = value.slice(start, start + available);
  const localCursor = cursor - start;
  const before = visible.slice(0, localCursor);
  const at = visible.charAt(localCursor) || " ";
  const after = visible.slice(localCursor + (at === " " && localCursor >= visible.length ? 0 : 1));

  return (
    <Text color={TUI_COLOR.text}>
      {start > 0 ? "..." : ""}
      {before}
      {active ? <Text inverse>{at}</Text> : at.trimEnd()}
      {after}
    </Text>
  );
}
