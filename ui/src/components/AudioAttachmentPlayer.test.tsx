// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AudioAttachmentPlayer } from "./AudioAttachmentPlayer";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const playingElements = new Set<HTMLMediaElement>();
const play = vi.fn<(this: HTMLMediaElement) => Promise<void>>();

beforeEach(() => {
  // jsdom has no media playback; stand in for the element's own state and events.
  play.mockImplementation(async function (this: HTMLMediaElement) {
    playingElements.add(this);
    this.dispatchEvent(new Event("play"));
  });
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(play);
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => undefined);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (this: HTMLMediaElement) {
    if (playingElements.delete(this)) this.dispatchEvent(new Event("pause"));
  });
  vi.spyOn(HTMLMediaElement.prototype, "paused", "get").mockImplementation(function (this: HTMLMediaElement) {
    return !playingElements.has(this);
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  playingElements.clear();
  vi.restoreAllMocks();
});

const button = (label: string) => host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
const click = (label: string) => act(async () => button(label)!.click());

describe("AudioAttachmentPlayer", () => {
  it("plays one sound at a time, toggles, and stops when removed", async () => {
    await act(async () => root.render(<>
      <AudioAttachmentPlayer src="/a" name="a.mp3">Listen</AudioAttachmentPlayer>
      <AudioAttachmentPlayer src="/b" name="b.mp3" />
    </>));
    await click("Play a.mp3");
    expect(button("Pause a.mp3")).not.toBeNull();

    await click("Play b.mp3");
    expect(button("Play a.mp3")).not.toBeNull();
    expect([...playingElements].map((element) => element.getAttribute("src"))).toEqual(["/b"]);

    await click("Pause b.mp3");
    expect(playingElements.size).toBe(0);

    await click("Play a.mp3");
    await act(async () => root.render(null));
    expect(playingElements.size).toBe(0);
  });

  it("shows the time and seeks once the length is known", async () => {
    await act(async () => root.render(<AudioAttachmentPlayer src="/a" name="a.mp3" />));
    expect(host.querySelector("input")).toBeNull();
    await click("Play a.mp3");
    const audio = host.querySelector("audio")!;
    Object.defineProperty(audio, "duration", { value: 60 });
    await act(async () => { audio.dispatchEvent(new Event("durationchange")); });
    expect(host.textContent).toContain("0:00 / 1:00");

    const seek = host.querySelector<HTMLInputElement>('input[aria-label="Seek a.mp3"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(seek, "30");
      seek.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(audio.currentTime).toBe(30);
    expect(host.textContent).toContain("0:30 / 1:00");
  });

  it("reports a sound that cannot be played, but not an interrupted start", async () => {
    await act(async () => root.render(<AudioAttachmentPlayer src="/a" name="a.mp3" />));
    play.mockRejectedValueOnce(new DOMException("interrupted", "AbortError"));
    await click("Play a.mp3");
    expect(host.textContent).not.toContain("Could not play");
    play.mockRejectedValueOnce(new DOMException("unsupported", "NotSupportedError"));
    await click("Play a.mp3");
    expect(host.querySelector('[role="status"]')?.textContent).toBe("Could not play");
  });
});
