export type VcsKind = "svn" | "git";

export interface WorkingCopy {
  kind: VcsKind;
  id: string;
  name: string;
  path: string;
  url: string;
  repoRoot: string;
  revision: number;
  username?: string | null;
  group?: string | null;
}

export interface RepoBookmark {
  id: string;
  name: string;
  url: string;
  username?: string | null;
  group?: string | null;
}

export type LocaleSetting = "system" | "zh-CN" | "en-US";

export interface AiSettings {
  endpoint: string;
  model: string;
  language: "auto" | "zh-CN" | "en-US";
  promptCommit?: string;
  promptReview?: string;
  promptSummary?: string;
  promptConflict?: string;
}

export type AccentColor = "blue" | "amber" | "emerald" | "violet" | "rose" | "slate";
export type IconStyle = "auto" | "light" | "dark";
export type SettingsTab =
  | "general"
  | "diff"
  | "git"
  | "svn"
  | "ai"
  | "accounts"
  | "shortcuts"
  | "backup"
  | "about";

export interface AppSettings {
  svnBinary?: string | null;
  gitBinary?: string | null;
  gitPullMode?: "ff-only" | "merge" | "rebase";
  gitAutoPrune?: boolean;
  gitSignCommits?: boolean;
  gitSigningFormat?: "gpg" | "ssh";
  gitSigningKey?: string | null;
  externalDiffTool?: string | null;
  externalMergeTool?: string | null;
  terminalApp?: string | null;
  editorCommand?: string | null;
  theme: "system" | "light" | "dark";
  accentColor: AccentColor;
  iconStyle: IconStyle;
  locale: LocaleSetting;
  autoWatch: boolean;
  defaultViewMode: "flat" | "tree";
  defaultDiffMode: "split" | "unified";
  fontSize: number;
  uiFontSize: number;
  codeLineHeight: number;
  httpProxy?: string | null;
  diffIgnoreWhitespace: boolean;
  defaultLogLimit: number;
  trustServerCert: boolean;
  globalIgnores: string[];
  autoOpenTranscriptOnError: boolean;
  ai: AiSettings;
}

export interface SvnProperty {
  name: string;
  value: string;
}

export interface WorkspaceConfig {
  workingCopies: WorkingCopy[];
  repositories: RepoBookmark[];
  wcGroups: string[];
  repoGroups: string[];
  recentCommitMessages: string[];
  settings: AppSettings;
}

export interface SvnInfo {
  path: string;
  url: string;
  repoRoot: string;
  repoUuid: string;
  revision: number;
  lastChangedRev: number;
  lastChangedAuthor: string;
  lastChangedDate: string;
  nodeKind: string;
}

export interface LockInfo {
  owner: string;
  comment?: string | null;
  created?: string | null;
}

export interface StatusEntry {
  path: string;
  itemStatus: string;
  propsStatus: string;
  revision?: number | null;
  copied: boolean;
  treeConflicted: boolean;
  changelist?: string | null;
  lock?: LockInfo | null;
  isDir: boolean;
}

export type ConflictSideReason = "missing" | "binary" | "tooLarge" | "readError";

export interface ConflictSide {
  available: boolean;
  content: string | null;
  reason: string | null;
  reasonCode: ConflictSideReason | null;
}

export interface TreeConflictInfo {
  action: string;
  operation: string;
  kind: string;
  reason: string;
}

export interface ConflictDetail {
  path: string;
  isTextConflict: boolean;
  isPropertyConflict: boolean;
  isTreeConflict: boolean;
  isBinaryConflict: boolean;
  mine: ConflictSide;
  base: ConflictSide;
  theirs: ConflictSide;
  working: ConflictSide;
  propertyDescription: string | null;
  treeConflict: TreeConflictInfo | null;
}

export interface LogPath {
  action: string;
  kind?: string | null;
  path: string;
  copyfromPath?: string | null;
  copyfromRev?: number | null;
}

export interface LogEntry {
  revision: number;
  author: string;
  date: string;
  message: string;
  paths: LogPath[];
}

export interface RepoListEntry {
  kind: "file" | "dir" | string;
  name: string;
  url: string;
  size?: number | null;
  commitRev: number;
  commitAuthor: string;
  commitDate: string;
}

export interface BlameLine {
  lineNumber: number;
  revision?: number | null;
  author: string;
  date: string;
  content: string;
}

export interface DiffResult {
  path: string;
  isBinary: boolean;
  isImage: boolean;
  isUnchanged?: boolean;
  plainContent?: string | null;
  unifiedDiff: string;
  baseImageDataUrl?: string | null;
  workingImageDataUrl?: string | null;
}

export interface TranscriptEntry {
  id: string;
  timestamp: string;
  command: string;
  cwd?: string | null;
  exitCode?: number | null;
  durationMs: number;
  stdout: string;
  stderr: string;
  ok: boolean;
}

export interface AppError {
  code: string;
  message: string;
  url?: string | null;
}

export interface HygieneIssue {
  path: string;
  rule: string;
  line?: number | null;
  detail?: string | null;
}

export interface Shelf {
  id: string;
  name: string;
  wcPath: string;
  createdAt: string;
  paths: string[];
}

export interface WcHealth {
  path: string;
  url: string;
  repoRoot: string;
  revision: number;
  lastChangedRev: number;
  lastChangedAuthor: string;
  lastChangedDate: string;
  modified: number;
  added: number;
  deleted: number;
  conflicted: number;
  missing: number;
  unversioned: number;
  locked: number;
  mixedRevisions: boolean;
  svnversion?: string | null;
}

export interface TaskProgressEvent {
  taskId: string;
  label: string;
  line?: string | null;
  done: boolean;
  ok: boolean;
  message?: string | null;
}

export interface CommitSplitGroup {
  title: string;
  message: string;
  files: string[];
}

export interface AiStreamDeltaEvent {
  requestId: string;
  delta: string;
}
