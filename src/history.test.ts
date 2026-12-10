import { describe, expect, it } from "vitest";
import { History, type Command } from "./history";

function counter() {
  const state = { value: 0 };
  const add = (n: number): Command => ({
    label: `+${n}`,
    redo: () => (state.value += n),
    undo: () => (state.value -= n),
  });
  return { state, add };
}

describe("History", () => {
  it("executes, undoes and redoes", () => {
    const { state, add } = counter();
    const h = new History("New");
    h.exec(add(2));
    h.exec(add(3));
    expect(state.value).toBe(5);
    h.undo();
    expect(state.value).toBe(2);
    h.redo();
    expect(state.value).toBe(5);
  });

  it("ignores undo and redo at the ends", () => {
    const { state, add } = counter();
    const h = new History("New");
    h.undo();
    h.exec(add(1));
    h.redo();
    expect(state.value).toBe(1);
    expect(h.canRedo).toBe(false);
  });

  it("truncates the redo tail on a new command", () => {
    const { state, add } = counter();
    const h = new History("New");
    h.exec(add(1));
    h.exec(add(10));
    h.undo();
    h.exec(add(100));
    expect(state.value).toBe(101);
    expect(h.labels).toEqual(["New", "+1", "+100"]);
    expect(h.canRedo).toBe(false);
  });

  it("records an already-applied command without re-running it", () => {
    const { state, add } = counter();
    const h = new History("New");
    state.value = 7;
    h.record(add(7));
    expect(state.value).toBe(7);
    h.undo();
    expect(state.value).toBe(0);
  });

  it("jumps to any position", () => {
    const { state, add } = counter();
    const h = new History("New");
    [1, 2, 4, 8].forEach((n) => h.exec(add(n)));
    h.jumpTo(1);
    expect(state.value).toBe(1);
    expect(h.position).toBe(1);
    h.jumpTo(3);
    expect(state.value).toBe(7);
    h.jumpTo(0);
    expect(state.value).toBe(0);
  });

  it("drops the oldest entries past the limit", () => {
    const { state, add } = counter();
    const h = new History("New", 2);
    [1, 2, 4].forEach((n) => h.exec(add(n)));
    expect(h.labels).toEqual(["New", "+2", "+4"]);
    h.jumpTo(0);
    expect(state.value).toBe(1);
  });

  it("notifies listeners on change", () => {
    const { add } = counter();
    const h = new History("New");
    let calls = 0;
    h.onChange = () => calls++;
    h.exec(add(1));
    h.undo();
    h.redo();
    h.jumpTo(0);
    expect(calls).toBe(4);
  });
});
