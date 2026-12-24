// @vitest-environment jsdom
import { expect, it } from "vitest";
import { startKoreanUiOverlay } from "./ko-overlay";

it("shows a covered blocked task as waiting and a stuck one as blocked", () => {
  const texts: Array<[string, string]> = [
    ["Waiting · LYI-55", "대기 중 · LYI-55"],
    ["Waiting · LYI-55 +2", "대기 중 · LYI-55 외 2건"],
    ["Waiting", "대기 중"],
    ["Blocked · covered by active dependency LYI-55", "대기 중 · LYI-55 완료를 기다리는 중"],
    ["Blocked · waiting on active sub-task LYI-55", "대기 중 · LYI-55 완료를 기다리는 중"],
    ["Blocked · covered by 1 active dependency", "대기 중 · 앞 작업 1개를 기다리는 중"],
    ["Blocked · covered by 3 active dependencies", "대기 중 · 앞 작업 3개를 기다리는 중"],
    ["Blocked · waiting on 3 active sub-tasks", "대기 중 · 하위 작업 3개를 기다리는 중"],
    ["Blocked", "차단됨"],
    ["Play cry.mp3", "cry.mp3 재생"],
    ["Pause cry.mp3", "cry.mp3 일시 중지"],
    ["Play the game", "Play the game"],
    ["12/24: 1,204 runs", "12/24: 실행 1,204회"],
    ["12/24: 1 task", "12/24: 작업 1개"],
    ["3.5 pp", "3.5%p"],
    ["vs 12/13–12/18", "12/13–12/18 대비"],
  ];
  for (const [english] of texts) {
    const span = document.body.appendChild(document.createElement("span"));
    span.textContent = english;
  }
  startKoreanUiOverlay();
  expect(Array.from(document.querySelectorAll("span"), (span) => span.textContent)).toEqual(texts.map(([, korean]) => korean));
});
