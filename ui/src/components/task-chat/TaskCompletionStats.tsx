import { useQuery } from "@tanstack/react-query";
import { issuesApi } from "@/api/issues";
import { getUiLocale } from "@/i18n/ko-overlay";
import { queryKeys } from "@/lib/queryKeys";
import { formatDurationMs, formatTokens } from "@/lib/utils";

/**
 * Totals shown under the last message of a finished task. Time is the sum of
 * run durations, so waiting between runs (people, blockers, queue) is not
 * counted. Numbers are read live because usage receipts can arrive after the
 * last reply is posted.
 */
export function TaskCompletionStats({ issueId }: { issueId: string }) {
  const { data } = useQuery({
    queryKey: queryKeys.issues.costSummary(issueId),
    queryFn: () => issuesApi.getCostSummary(issueId),
    refetchOnMount: "always",
    // The finishing run records its usage shortly after the task turns done.
    refetchInterval: (query) => (query.state.dataUpdateCount < 4 ? 5_000 : false),
  });
  if (!data) return null;
  const tokens = data.inputTokens + data.cachedInputTokens + data.outputTokens;
  if (data.runCount === 0 && tokens === 0) return null;

  const ko = getUiLocale() === "ko";
  const subtasks = data.issueCount - 1;
  const breakdown = ko
    ? `입력 ${formatTokens(data.inputTokens)} · 캐시 ${formatTokens(data.cachedInputTokens)} · 출력 ${formatTokens(data.outputTokens)}`
    : `in ${formatTokens(data.inputTokens)} · cached ${formatTokens(data.cachedInputTokens)} · out ${formatTokens(data.outputTokens)}`;
  const parts = [
    ko
      ? `작업 시간 ${formatDurationMs(data.runtimeMs)} (대기 제외)`
      : `Work time ${formatDurationMs(data.runtimeMs)} (excluding waits)`,
    ko ? `토큰 ${formatTokens(tokens)} (${breakdown})` : `Tokens ${formatTokens(tokens)} (${breakdown})`,
  ];
  if (subtasks > 0) {
    parts.push(ko ? `하위 작업 ${subtasks}개 포함` : `includes ${subtasks} subtask${subtasks === 1 ? "" : "s"}`);
  }

  return (
    <p className="mt-3 text-xs text-muted-foreground" data-testid="task-completion-stats" data-no-translate>
      {parts.join(" · ")}
    </p>
  );
}
