import { useEffect, useRef, useState, type ReactNode } from "react";
import { Pause, Play } from "lucide-react";
import { formatDuration } from "@/lib/issue-output";
import { cn } from "@/lib/utils";

/** The sound now playing. Starting another one pauses it, so sounds never overlap. */
let activeAudio: HTMLAudioElement | null = null;

/**
 * Plays an audio attachment in place. Nothing is fetched until the first
 * press; after that the time and, unless `compact`, a seek bar appear.
 * Ink follows the surrounding text so it reads on the viewer's blue messages too.
 */
export function AudioAttachmentPlayer({ src, name, children, compact = false, className }: {
  src: string;
  /** File name, for the accessible labels. */
  name: string;
  /** Visible label beside the play icon, such as the text of a link. */
  children?: ReactNode;
  compact?: boolean;
  className?: string;
}) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [started, setStarted] = useState(false);
  const [failed, setFailed] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);

  useEffect(() => {
    const audio = audioRef.current;
    return () => {
      audio?.pause();
      if (activeAudio === audio) activeAudio = null;
    };
  }, []);

  const toggle = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (!audio.paused) {
      audio.pause();
      return;
    }
    if (activeAudio !== audio) activeAudio?.pause();
    activeAudio = audio;
    setStarted(true);
    // A failed load stays failed until it is loaded again.
    if (failed) audio.load();
    setFailed(false);
    audio.play().catch((error: unknown) => {
      // Pausing before playback begins rejects with AbortError; that is not a failure.
      if (!(error instanceof DOMException && error.name === "AbortError")) setFailed(true);
    });
  };

  const Icon = playing ? Pause : Play;
  return (
    <span className={cn("inline-flex max-w-full items-center gap-2 align-middle", className)} data-testid="audio-attachment-player">
      <audio
        ref={audioRef}
        src={src}
        preload="none"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onError={() => { setPlaying(false); setFailed(true); }}
        onTimeUpdate={(event) => setTime(event.currentTarget.currentTime)}
        onDurationChange={(event) => {
          const next = event.currentTarget.duration;
          setDuration(Number.isFinite(next) ? next : 0);
        }}
      />
      <button
        type="button"
        onClick={toggle}
        aria-label={`${playing ? "Pause" : "Play"} ${name}`}
        title={`${playing ? "Pause" : "Play"} ${name}`}
        className="inline-flex min-w-0 cursor-pointer items-center gap-1.5 rounded-md border border-current/25 px-2 py-1 text-xs font-medium text-inherit outline-none hover:bg-current/10 focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11 pointer-coarse:min-w-11 pointer-coarse:justify-center"
      >
        <Icon className="size-3.5 shrink-0" aria-hidden />
        {children ? <span className="min-w-0 break-words">{children}</span> : null}
      </button>
      {failed ? (
        <span role="status" className="text-xs text-destructive">Could not play</span>
      ) : started ? (
        <>
          {compact ? null : (
            <input
              type="range"
              min={0}
              max={duration || 1}
              step="any"
              value={Math.min(time, duration || 1)}
              disabled={!duration}
              aria-label={`Seek ${name}`}
              aria-valuetext={`${formatDuration(time)} of ${formatDuration(duration)}`}
              className="h-4 w-24 shrink-0 cursor-pointer accent-current"
              onChange={(event) => {
                const next = Number(event.currentTarget.value);
                setTime(next);
                if (audioRef.current) audioRef.current.currentTime = next;
              }}
            />
          )}
          <span className="shrink-0 whitespace-nowrap font-mono text-xs tabular-nums opacity-80">
            {formatDuration(time)}{duration ? ` / ${formatDuration(duration)}` : ""}
          </span>
        </>
      ) : null}
    </span>
  );
}
