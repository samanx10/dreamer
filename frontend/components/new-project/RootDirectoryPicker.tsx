"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { ChevronRight, Folder, FolderOpen } from "lucide-react";
import { listGithubRepoContents, listRepoBranches, describeApiError } from "@/lib/dashboard-api";
import type { RepoBranch, RepoEntry } from "@/lib/dashboard-types";
import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { Dialog } from "@/components/ui/Dialog";
import { Field } from "@/components/ui/Input";
import { RadioDot } from "@/components/ui/RadioDot";
import { Select } from "@/components/ui/Select";
import { Skeleton, SkeletonGroup } from "@/components/ui/Skeleton";
import { Spinner } from "@/components/ui/Spinner";
import { focusRingInset } from "@/components/ui/styles";
import { cn } from "@/lib/utils";

interface DirectoryNode {
  entry: RepoEntry;
  expanded: boolean;
  loading: boolean;
  error: string | null;
  children: DirectoryNode[] | null; // null = not yet fetched
}

const ROW =
  "flex h-8 w-full cursor-pointer select-none items-center gap-2 rounded-control pr-2 text-left text-body text-text transition-colors duration-instant";

/** One folder option: a radio row plus the chevron that opens it. */
function TreeRow({
  path,
  name,
  depth,
  selected,
  tabbable,
  expandable,
  expanded,
  loading,
  onSelect,
  onToggle,
}: {
  path: string;
  name: string;
  depth: number;
  selected: boolean;
  /** The one row in the tab order: the selected row, or its nearest visible ancestor when a parent is collapsed. */
  tabbable: boolean;
  expandable: boolean;
  expanded: boolean;
  loading: boolean;
  onSelect: (path: string) => void;
  onToggle?: (path: string) => void;
}) {
  const FolderIcon = expanded ? FolderOpen : Folder;
  return (
    <div
      role="radio"
      aria-checked={selected}
      tabIndex={tabbable ? 0 : -1}
      data-path={path}
      data-expandable={expandable || undefined}
      data-expanded={expanded || undefined}
      onClick={() => onSelect(path)}
      className={cn(ROW, focusRingInset, selected ? "bg-surface-hover" : "hover:bg-surface-hover")}
      style={{ paddingLeft: `${8 + depth * 20}px` }}
    >
      <span
        aria-hidden
        onClick={(e) => {
          if (!expandable || !onToggle) return;
          e.stopPropagation();
          onToggle(path);
        }}
        className="flex size-4 shrink-0 items-center justify-center text-text-subtle hover:text-text"
      >
        {loading ? (
          <Spinner size={14} />
        ) : expandable ? (
          <ChevronRight
            width={14}
            height={14}
            strokeWidth={1.75}
            className={cn("transition-transform duration-fast", expanded && "rotate-90")}
          />
        ) : null}
      </span>
      <RadioDot checked={selected} />
      <FolderIcon width={14} height={14} strokeWidth={1.75} aria-hidden className="shrink-0 text-text-subtle" />
      <span className="truncate">{name}</span>
    </div>
  );
}

/**
 * One row in the tree — recursive, since a directory can itself contain
 * directories. Only ever renders `dir` entries (files don't matter for a
 * root-directory picker, and aren't navigable further).
 */
function DirectoryRow({
  node,
  depth,
  selectedPath,
  tabbablePath,
  onSelect,
  onToggle,
}: {
  node: DirectoryNode;
  depth: number;
  selectedPath: string;
  tabbablePath: string;
  onSelect: (path: string) => void;
  onToggle: (path: string) => void;
}) {
  return (
    <>
      <TreeRow
        path={node.entry.path}
        name={node.entry.name}
        depth={depth}
        selected={selectedPath === node.entry.path}
        tabbable={tabbablePath === node.entry.path}
        expandable={node.children === null || node.children.length > 0}
        expanded={node.expanded}
        loading={node.loading}
        onSelect={onSelect}
        onToggle={onToggle}
      />

      {node.error && (
        <p className="py-1 text-caption text-danger" style={{ paddingLeft: `${52 + depth * 20}px` }}>
          {node.error}
        </p>
      )}

      {node.expanded &&
        node.children?.map((child) => (
          <DirectoryRow
            key={child.entry.path}
            node={child}
            depth={depth + 1}
            selectedPath={selectedPath}
            tabbablePath={tabbablePath}
            onSelect={onSelect}
            onToggle={onToggle}
          />
        ))}
    </>
  );
}

/** Finds a node by path anywhere in the tree, for updating it immutably after an async fetch resolves. */
function updateNodeByPath(
  nodes: DirectoryNode[],
  path: string,
  update: (node: DirectoryNode) => DirectoryNode
): DirectoryNode[] {
  return nodes.map((node) => {
    if (node.entry.path === path) return update(node);
    if (node.children) return { ...node, children: updateNodeByPath(node.children, path, update) };
    return node;
  });
}

/**
 * The visible row that stands in for `target` in the tab order: the row
 * itself, or the deepest ancestor still shown when a parent is collapsed.
 * "" (the repository root row) when nothing on the path is visible.
 */
function visiblePathFor(nodes: DirectoryNode[], target: string): string {
  for (const node of nodes) {
    const path = node.entry.path;
    if (path === target) return path;
    if (target.startsWith(`${path}/`)) {
      return node.expanded && node.children ? visiblePathFor(node.children, target) || path : path;
    }
  }
  return "";
}

export function RootDirectoryPicker({
  repoFullName,
  branch,
  onContinue,
  onCancel,
}: {
  repoFullName: string;
  /** The repo's actual default branch (from GitHub) — used to flag which
   * option in the branch dropdown is "(default)" and as the initial
   * selection, but the branch the user ends up building from is whatever
   * they pick, not necessarily this one. */
  branch: string;
  onContinue: (rootDirectory: string, branch: string) => void;
  onCancel: () => void;
}) {
  const [roots, setRoots] = useState<DirectoryNode[] | null>(null);
  const [rootError, setRootError] = useState<string | null>(null);
  // "" means the repo root itself — selectable from the start, matching
  // screenshot 1's "apps" row being pre-selected by default rather than
  // requiring the user to explicitly pick the top level first.
  const [selectedPath, setSelectedPath] = useState("");

  // NEW — which branch to deploy. Starts on the repo's default branch and
  // is fetched directly from GitHub so the user can pick any branch that
  // actually exists, not just type one in.
  const [selectedBranch, setSelectedBranch] = useState(branch);
  const [branches, setBranches] = useState<RepoBranch[] | null>(null);
  const [branchesError, setBranchesError] = useState<string | null>(null);
  const [branchesLoading, setBranchesLoading] = useState(true);

  const hasRequestedRoot = useRef(false);
  const hasRequestedBranches = useRef(false);

  async function loadRoot(forBranch: string) {
    setRootError(null);
    try {
      const entries = await listGithubRepoContents(repoFullName, forBranch, "");
      setRoots(
        entries
          .filter((e) => e.type === "dir")
          .map((entry) => ({ entry, expanded: false, loading: false, error: null, children: null }))
      );
    } catch (err) {
      setRootError(describeApiError(err, "Failed to load repository contents"));
    }
  }

  // Fires exactly once on mount — the ref (not just the `roots === null`
  // state check) is what prevents a second concurrent fetch firing during
  // the window where the first request is still in flight and `roots` is
  // still null.
  useEffect(() => {
    if (hasRequestedRoot.current) return;
    hasRequestedRoot.current = true;
    loadRoot(branch);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (hasRequestedBranches.current) return;
    hasRequestedBranches.current = true;
    listRepoBranches(repoFullName, branch)
      .then(setBranches)
      .catch((err) => setBranchesError(describeApiError(err, "Failed to load branches")))
      .finally(() => setBranchesLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Switching branches re-fetches the root listing for the new ref and
  // resets any selected/expanded folder state — a path selected on one
  // branch isn't guaranteed to exist on another.
  function handleBranchChange(nextBranch: string) {
    if (nextBranch === selectedBranch) return;
    setSelectedBranch(nextBranch);
    setSelectedPath("");
    setRoots(null);
    loadRoot(nextBranch);
  }

  async function toggleNode(path: string) {
    function findNode(nodes: DirectoryNode[]): DirectoryNode | null {
      for (const node of nodes) {
        if (node.entry.path === path) return node;
        if (node.children) {
          const found = findNode(node.children);
          if (found) return found;
        }
      }
      return null;
    }

    if (!roots) return;
    const node = findNode(roots);
    if (!node) return;

    // Collapsing never needs a fetch — just flip the flag.
    if (node.expanded) {
      setRoots((prev) => prev && updateNodeByPath(prev, path, (n) => ({ ...n, expanded: false })));
      return;
    }

    // Already fetched once — re-expand without hitting the API again.
    if (node.children !== null) {
      setRoots((prev) => prev && updateNodeByPath(prev, path, (n) => ({ ...n, expanded: true })));
      return;
    }

    setRoots((prev) => prev && updateNodeByPath(prev, path, (n) => ({ ...n, loading: true, error: null })));

    try {
      const entries = await listGithubRepoContents(repoFullName, selectedBranch, path);
      const children: DirectoryNode[] = entries
        .filter((e) => e.type === "dir")
        .map((entry) => ({ entry, expanded: false, loading: false, error: null, children: null }));

      setRoots(
        (prev) =>
          prev &&
          updateNodeByPath(prev, path, (n) => ({ ...n, loading: false, expanded: true, children }))
      );
    } catch (err) {
      const message = describeApiError(err, "Failed to load this folder");
      setRoots((prev) => prev && updateNodeByPath(prev, path, (n) => ({ ...n, loading: false, error: message })));
    }
  }

  const tabbablePath = roots ? visiblePathFor(roots, selectedPath) : "";

  /**
   * Arrow keys move between visible rows, Right opens a folder, Left closes
   * it, Enter or Space selects. Rows use a roving tabindex: only the
   * selected row (or its nearest visible ancestor) is in the tab order.
   */
  function handleTreeKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const rows = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]'));
    const current = event.target as HTMLElement;
    const index = rows.indexOf(current);
    if (index === -1) return;
    const path = current.dataset.path ?? "";
    const focusAt = (i: number) => rows[Math.max(0, Math.min(rows.length - 1, i))]?.focus();

    switch (event.key) {
      case "ArrowDown":
        focusAt(index + 1);
        break;
      case "ArrowUp":
        focusAt(index - 1);
        break;
      case "Home":
        focusAt(0);
        break;
      case "End":
        focusAt(rows.length - 1);
        break;
      case "ArrowRight":
        if (current.dataset.expandable && !current.dataset.expanded) void toggleNode(path);
        else focusAt(index + 1);
        break;
      case "ArrowLeft":
        if (current.dataset.expanded) void toggleNode(path);
        break;
      case "Enter":
      case " ":
        setSelectedPath(path);
        break;
      default:
        return;
    }
    event.preventDefault();
  }

  const branchOptions = (branches ?? [{ name: selectedBranch, isDefault: false }]).map((b) => ({
    value: b.name,
    label: b.name,
    hint: b.isDefault ? "Default" : undefined,
  }));

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
      size="lg"
      title="Root directory"
      description="Pick the folder that holds your source code. For a monorepo, create one project per folder you want to deploy."
      footer={
        <>
          <Button variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => onContinue(selectedPath, selectedBranch)} disabled={!roots}>
            Continue
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field
          label="Branch"
          helper={branchesError ? `Couldn't fetch branches from GitHub. Deploying from "${selectedBranch}".` : undefined}
        >
          {(control) => (
            <Select
              id={control.id}
              aria-describedby={control["aria-describedby"]}
              value={selectedBranch}
              onValueChange={handleBranchChange}
              disabled={branchesLoading || !branches}
              options={branchOptions}
              className="font-mono"
            />
          )}
        </Field>

        <div className="flex flex-col gap-1.5">
          <span id="root-directory-label" className="text-body-strong text-text">
            Folder
          </span>
          <div className="max-h-[45vh] overflow-y-auto rounded-card border border-border p-1">
            {rootError && (
              <Callout tone="danger" title="Couldn't load the repository" className="m-1">
                {rootError}
              </Callout>
            )}

            {!roots && !rootError && (
              <SkeletonGroup label="Loading folders" className="flex flex-col gap-1 p-1">
                {[0, 1, 2, 3].map((i) => (
                  <Skeleton key={i} className="h-6" />
                ))}
              </SkeletonGroup>
            )}

            {roots && (
              <div role="radiogroup" aria-labelledby="root-directory-label" onKeyDown={handleTreeKeyDown}>
                {/* The repo root itself — always selectable, listed above the folder tree. */}
                <TreeRow
                  path=""
                  name="./ (repository root)"
                  depth={0}
                  selected={selectedPath === ""}
                  tabbable={tabbablePath === ""}
                  expandable={false}
                  expanded={false}
                  loading={false}
                  onSelect={setSelectedPath}
                />
                {roots.map((node) => (
                  <DirectoryRow
                    key={node.entry.path}
                    node={node}
                    depth={1}
                    selectedPath={selectedPath}
                    tabbablePath={tabbablePath}
                    onSelect={setSelectedPath}
                    onToggle={toggleNode}
                  />
                ))}
              </div>
            )}
          </div>
          <p className="text-caption text-text-subtle">
            Arrow keys move, Right and Left open and close a folder, Enter selects.
          </p>
        </div>
      </div>
    </Dialog>
  );
}
