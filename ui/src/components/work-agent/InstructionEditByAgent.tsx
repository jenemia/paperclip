import { useState } from "react";
import { issuesApi } from "@/api/issues";
import { Button } from "../ui/button";
import { Textarea } from "../ui/textarea";

/**
 * Fork feature: ask the agent itself to revise its instruction .md.
 *
 * Creates a task assigned to the agent with the current file content and the
 * natural-language request. The agent edits its instructions file during the
 * run; Paperclip preserves that edit as an instruction candidate in this tab,
 * where a human reviews the proposed content against the current file and
 * only then applies it (resolve). Nothing is applied automatically.
 */
export function InstructionEditByAgent({
  agentId,
  agentName,
  companyId,
  filePath,
  currentContent,
  onRequested,
}: {
  agentId: string;
  agentName: string;
  companyId?: string;
  filePath: string;
  currentContent: string;
  onRequested?: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [request, setRequest] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function submit() {
    if (!companyId || !request.trim() || busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await issuesApi.create(companyId, {
        title: `지시문 수정 제안: ${filePath}`,
        description: [
          `당신(${agentName})의 지시문 파일 \`${filePath}\`를 아래 요청에 맞게 수정하세요.`,
          "",
          "## 수정 요청",
          request.trim(),
          "",
          "## 규칙",
          "- 수정은 지시문 파일에 직접 반영하세요. 변경분은 후보(candidate)로 보존되어 사람이 이 탭에서 검토·승인한 뒤에만 적용됩니다.",
          "- 요청과 무관한 내용은 바꾸지 마세요.",
          "- 무엇을 왜 바꿨는지 작업 댓글에 짧게 남기세요.",
          "",
          "## 현재 파일 내용",
          "```markdown",
          currentContent,
          "```",
        ].join("\n"),
        assigneeAgentId: agentId,
        status: "todo",
      });
      setRequest("");
      setExpanded(false);
      setNotice(
        "수정 요청 작업을 만들었습니다. 에이전트 실행이 끝나면 이 탭에 수정 후보가 나타나고, 검토 후 승인하면 적용됩니다.",
      );
      onRequested?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  // Collapsed by default so the instruction editor stays the tab's primary text field.
  if (!expanded) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3">
        <p className="text-xs text-muted-foreground">
          {notice ?? `자연어로 요청하면 ${agentName} 에이전트가 ${filePath} 수정안을 만듭니다. 승인 전에는 적용되지 않습니다.`}
        </p>
        <Button type="button" variant="outline" size="sm" onClick={() => setExpanded(true)}>
          agent를 통해 변경
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-2 rounded-lg border border-border p-3">
      <p className="text-sm font-medium">agent를 통해 {filePath} 변경</p>
      <p className="text-xs text-muted-foreground">
        자연어로 요청하면 {agentName} 에이전트(현재 설정된 모델)가 수정안을 만들고, 이 탭에서
        현재 내용과 비교해 승인한 뒤에만 적용됩니다.
      </p>
      <Textarea
        value={request}
        onChange={(e) => setRequest(e.target.value)}
        rows={3}
        placeholder="예: 완료 보고에 스크린샷을 반드시 첨부하도록 규칙을 추가해줘"
      />
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {notice && <p className="text-sm text-muted-foreground">{notice}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setExpanded(false)}>
          닫기
        </Button>
        <Button type="button" size="sm" disabled={!request.trim() || busy} onClick={() => void submit()}>
          {busy ? "요청 중…" : "수정안 요청"}
        </Button>
      </div>
    </div>
  );
}
