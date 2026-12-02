import { act, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { readBoolPref, useBoolPref, writeBoolPref } from "@/lib/local-prefs";

// Fresh in-memory storage per test (newer Node versions shadow jsdom's localStorage).
beforeEach(() => {
  const store = new Map<string, string>();
  Object.defineProperty(window, "localStorage", {
    configurable: true,
    value: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, String(v)),
      removeItem: (k: string) => void store.delete(k),
      clear: () => store.clear(),
    },
  });
});

function Show({ label }: { label: string }) {
  const [on] = useBoolPref("whitelines");
  return <span>{`${label}:${on ? "on" : "off"}`}</span>;
}

describe("local prefs", () => {
  it("defaults to on for Whitelines and background removal", () => {
    expect(readBoolPref("whitelines")).toBe(true);
    expect(readBoolPref("removeBackground")).toBe(true);
  });

  it("stores the value in localStorage, not the database", () => {
    writeBoolPref("whitelines", false);
    expect(window.localStorage.getItem("desk-tutor:whitelines")).toBe("false");
    expect(readBoolPref("whitelines")).toBe(false);
  });

  it("updates every component using the pref (Study and Settings stay in step)", () => {
    render(
      <>
        <Show label="study" />
        <Show label="settings" />
      </>,
    );
    expect(screen.getByText("study:on")).toBeInTheDocument();
    act(() => writeBoolPref("whitelines", false));
    expect(screen.getByText("study:off")).toBeInTheDocument();
    expect(screen.getByText("settings:off")).toBeInTheDocument();
  });
});
