// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QuestionForm } from "./QuestionForm";

vi.mock("@/components/MarkdownBody", () => ({
  MarkdownBody: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
}));

vi.mock("./TaskChatRichInput", () => ({
  TaskChatRichInput: ({ value, onChange, autoFocus }: { value: string; onChange: (value: string) => void; autoFocus?: boolean }) => (
    <textarea value={value} data-autofocus={String(Boolean(autoFocus))} onChange={(event) => onChange(event.target.value)} />
  ),
}));

describe("QuestionForm written opinion", () => {
  let host: HTMLDivElement;
  let root: Root;
  const submit = vi.fn();

  beforeEach(() => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    submit.mockReset();
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    localStorage.clear();
  });

  const show = (answerMode: "single_select" | "multi_select", enabled = true) => act(async () => root.render(
    <QuestionForm id="interview" onSubmit={submit} questionSet={{
      schema: "paperclip.question_set.v1",
      questions: [{
        id: "scope", prompt: "Scope?", required: true, answerMode,
        options: [{ id: "all", label: "Everywhere", recommended: true }, { id: "one", label: "One screen" }],
        customAnswer: { enabled, label: "Another opinion" },
      }],
    }} />,
  ));
  const field = () => host.querySelector("textarea");
  const option = (label: string) => Array.from(host.querySelectorAll<HTMLElement>('[role="radio"], [role="checkbox"]'))
    .find((element) => element.textContent?.includes(label))!;
  const checked = (label: string) => option(label).getAttribute("aria-checked");
  const click = (element: HTMLElement) => act(async () => element.click());
  const type = (value: string) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field(), value);
    field()!.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const send = () => click(Array.from(host.querySelectorAll("button")).find((button) => button.textContent?.trim() === "Submit answers")!);
  const answers = () => submit.mock.calls[0]?.[0].answers;

  it("shows the field up front and lets typing replace a single choice without refocusing", async () => {
    await show("single_select");
    expect(field()).not.toBeNull();
    await click(option("Everywhere"));
    const editor = field();
    await type("한");
    // The same editor stays mounted and unfocused by us, so IME input survives.
    expect(field()).toBe(editor);
    expect(field()!.dataset.autofocus).toBe("false");
    expect(checked("Everywhere")).toBe("false");
    expect(checked("Another opinion")).toBe("true");
    await type("한 화면씩 단계적으로");
    await send();
    expect(answers()).toEqual({ scope: { selectedOptionIds: [], customText: "한 화면씩 단계적으로" } });
  });

  it("sends only the choice when it is picked after typing", async () => {
    await show("single_select");
    await type("Something else");
    await click(option("One screen"));
    await send();
    expect(answers()).toEqual({ scope: { selectedOptionIds: ["one"] } });
  });

  it("sends choices together with the written opinion when several are allowed", async () => {
    await show("multi_select");
    await click(option("Everywhere"));
    await type("And the lobby");
    await send();
    expect(answers()).toEqual({ scope: { selectedOptionIds: ["all"], customText: "And the lobby" } });
  });

  it("returns to unanswered when the text is cleared", async () => {
    await show("single_select");
    await type("x");
    await type("");
    expect(checked("Another opinion")).toBe("false");
    await send();
    expect(submit).not.toHaveBeenCalled();
  });

  it("hides the field when a listed choice is required", async () => {
    await show("single_select", false);
    expect(field()).toBeNull();
  });
});
