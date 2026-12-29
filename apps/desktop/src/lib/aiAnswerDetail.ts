/** Split a long AI answer into a concise default view and folded detail. */

export const AI_ANSWER_SUMMARY_MAX_CHARS = 150;
export const AI_ANSWER_SUMMARY_MAX_BULLETS = 5;

export interface AiAnswerParts {
  summary: string;
  detail: string;
}

const BULLET_LINE = /^\s*(?:[-*•]|\d+[.)])\s+/;

export function splitAiAnswer(content: string): AiAnswerParts {
  if (!content) return { summary: "", detail: "" };

  const summaryLines: string[] = [];
  const detailLines: string[] = [];
  let chars = 0;
  let bullets = 0;
  let inDetail = false;

  for (const line of content.split("\n")) {
    const isBullet = BULLET_LINE.test(line);
    if (!inDetail && summaryLines.some((s) => s.trim() !== "")) {
      const nextChars = chars + line.length;
      const nextBullets = bullets + (isBullet ? 1 : 0);
      if (
        nextBullets > AI_ANSWER_SUMMARY_MAX_BULLETS ||
        nextChars > AI_ANSWER_SUMMARY_MAX_CHARS
      ) {
        inDetail = true;
      }
    }

    if (inDetail) {
      detailLines.push(line);
    } else {
      summaryLines.push(line);
      chars += line.length;
      if (isBullet) bullets += 1;
    }
  }

  while (summaryLines.length > 0 && summaryLines[summaryLines.length - 1].trim() === "") {
    summaryLines.pop();
  }
  while (detailLines.length > 0 && detailLines[0].trim() === "") {
    detailLines.shift();
  }

  return { summary: summaryLines.join("\n"), detail: detailLines.join("\n") };
}
