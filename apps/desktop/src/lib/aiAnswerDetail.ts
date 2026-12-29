/** Split a long AI answer into a concise default view and folded detail. */
import { AI_SUMMARY_MAX_BULLETS, AI_SUMMARY_MAX_CHARS } from "./assistantPrompt";

export interface AiAnswerParts {
  summary: string;
  detail: string;
}

const BULLET_LINE = /^\s*(?:[-*•]|\d+[.)])\s+/;
const FENCE_LINE = /^\s*```/;

export function splitAiAnswer(content: string): AiAnswerParts {
  if (!content) return { summary: "", detail: "" };

  const summaryLines: string[] = [];
  const detailLines: string[] = [];
  let chars = 0;
  let bullets = 0;
  let inDetail = false;
  let fenceStart: number | null = null;

  for (const line of content.split("\n")) {
    if (inDetail) {
      detailLines.push(line);
      continue;
    }

    const isFenceLine = FENCE_LINE.test(line);

    if (fenceStart !== null) {
      summaryLines.push(line);
      chars += line.length;
      if (isFenceLine) {
        const start = fenceStart;
        fenceStart = null;
        const hasPriorContent = summaryLines
          .slice(0, start)
          .some((prior) => prior.trim() !== "");
        if (
          hasPriorContent &&
          (chars > AI_SUMMARY_MAX_CHARS || bullets > AI_SUMMARY_MAX_BULLETS)
        ) {
          detailLines.push(...summaryLines.splice(start));
          inDetail = true;
        }
      }
      continue;
    }

    const isBullet = BULLET_LINE.test(line);
    if (summaryLines.some((s) => s.trim() !== "")) {
      const nextChars = chars + line.length;
      const nextBullets = bullets + (isBullet ? 1 : 0);
      if (nextBullets > AI_SUMMARY_MAX_BULLETS || nextChars > AI_SUMMARY_MAX_CHARS) {
        inDetail = true;
      }
    }

    if (inDetail) {
      detailLines.push(line);
      continue;
    }

    if (isFenceLine) fenceStart = summaryLines.length;
    summaryLines.push(line);
    chars += line.length;
    if (isBullet) bullets += 1;
  }

  while (summaryLines.length > 0 && summaryLines[summaryLines.length - 1].trim() === "") {
    summaryLines.pop();
  }
  while (detailLines.length > 0 && detailLines[0].trim() === "") {
    detailLines.shift();
  }

  return { summary: summaryLines.join("\n"), detail: detailLines.join("\n") };
}
