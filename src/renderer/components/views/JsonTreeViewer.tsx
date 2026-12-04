import React, { useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Copy, Plus, Trash2 } from 'lucide-react';
import {
  collectAllExpandablePaths,
  flattenJsonTree,
  type FlatJsonNode
} from '@shared/dev-workbench-utils';

export type { FlatJsonNode };

function setAtPointer(root: unknown, pointer: string, nextVal: unknown, remove = false): unknown {
  if (!pointer) return remove ? undefined : nextVal;
  const parts = pointer
    .slice(1)
    .split('/')
    .map((p) => p.replace(/~1/g, '/').replace(/~0/g, '~'));

  const cloneNode = (node: unknown): unknown =>
    Array.isArray(node) ? [...node] : node && typeof node === 'object' ? { ...(node as Record<string, unknown>) } : node;

  const clonedRoot = cloneNode(root);
  let cur: unknown = clonedRoot;
  for (let i = 0; i < parts.length - 1; i++) {
    const seg = parts[i];
    if (Array.isArray(cur)) {
      const idx = Number(seg);
      cur[idx] = cloneNode(cur[idx]);
      cur = cur[idx];
    } else if (cur && typeof cur === 'object') {
      const rec = cur as Record<string, unknown>;
      rec[seg] = cloneNode(rec[seg]);
      cur = rec[seg];
    }
  }
  const last = parts[parts.length - 1];
  if (Array.isArray(cur)) {
    const idx = Number(last);
    if (remove) cur.splice(idx, 1);
    else cur[idx] = nextVal;
  } else if (cur && typeof cur === 'object') {
    const rec = cur as Record<string, unknown>;
    if (remove) delete rec[last];
    else rec[last] = nextVal;
  }
  return clonedRoot;
}

interface Props {
  data: unknown;
  onChange: (nextData: unknown) => void;
  onCopy: (text: string, label: string) => void;
}

const ROW_HEIGHT = 28;
const VIEWPORT_HEIGHT = 336;

export const JsonTreeViewer: React.FC<Props> = ({ data, onChange, onCopy }) => {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(['$']));
  const [search, setSearch] = useState('');
  const [scrollTop, setScrollTop] = useState(0);
  const [editingPointer, setEditingPointer] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);

  const flatNodes = useMemo(() => flattenJsonTree(data, expanded, search), [data, expanded, search]);
  const totalHeight = flatNodes.length * ROW_HEIGHT;
  const startIdx = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - 4);
  const visibleCount = Math.ceil(VIEWPORT_HEIGHT / ROW_HEIGHT) + 8;
  const visibleNodes = flatNodes.slice(startIdx, startIdx + visibleCount);

  const togglePath = (p: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(p)) next.delete(p);
      else next.add(p);
      return next;
    });
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search keys or values in tree..."
          className="flex-1 min-w-[160px] rounded-lg border border-lavray-border bg-lavray-bg px-2.5 py-1 text-[11.5px] outline-none"
        />
        <button
          type="button"
          onClick={() => setExpanded(collectAllExpandablePaths(data))}
          className="rounded bg-lavray-elevated px-2 py-1 text-[11px] hover:bg-lavray-hover"
        >
          Expand All
        </button>
        <button
          type="button"
          onClick={() => setExpanded(new Set(['$']))}
          className="rounded bg-lavray-elevated px-2 py-1 text-[11px] hover:bg-lavray-hover"
        >
          Collapse All
        </button>
      </div>

      <div
        ref={containerRef}
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
        style={{ height: VIEWPORT_HEIGHT }}
        className="overflow-auto rounded-lg border border-lavray-border bg-lavray-bg font-mono text-[11px]"
      >
        <div style={{ height: totalHeight, position: 'relative' }}>
          {visibleNodes.map((node, idx) => {
            const top = (startIdx + idx) * ROW_HEIGHT;
            const isOpen = expanded.has(node.path);
            const isEditing = editingPointer === node.pointer;

            return (
              <div
                key={node.path}
                style={{ top, height: ROW_HEIGHT, paddingLeft: 8 + node.depth * 14 }}
                className={`absolute left-0 right-0 flex items-center justify-between gap-2 pr-2 hover:bg-lavray-elevated/60 ${
                  node.matchesSearch ? 'bg-lavray-accent/15' : ''
                }`}
              >
                <div className="flex items-center gap-1 min-w-0 flex-1 truncate">
                  {node.isExpandable ? (
                    <button
                      type="button"
                      onClick={() => togglePath(node.path)}
                      aria-label={isOpen ? 'Collapse node' : 'Expand node'}
                      className="text-lavray-muted hover:text-lavray-text shrink-0"
                    >
                      {isOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                    </button>
                  ) : (
                    <span className="w-3.5 shrink-0" />
                  )}
                  <span className="text-lavray-accent font-semibold shrink-0">{node.keyLabel}:</span>
                  {isEditing ? (
                    <input
                      autoFocus
                      value={editDraft}
                      onChange={(e) => setEditDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          try {
                            const parsedVal = JSON.parse(editDraft);
                            onChange(setAtPointer(data, node.pointer, parsedVal));
                          } catch {
                            onChange(setAtPointer(data, node.pointer, editDraft));
                          }
                          setEditingPointer(null);
                        } else if (e.key === 'Escape') {
                          setEditingPointer(null);
                        }
                      }}
                      className="flex-1 rounded border border-lavray-accent bg-lavray-surface px-1 text-[11px] outline-none"
                    />
                  ) : (
                    <span
                      onDoubleClick={() => {
                        if (!node.isExpandable && node.pointer) {
                          setEditingPointer(node.pointer);
                          setEditDraft(JSON.stringify(node.value));
                        }
                      }}
                      title={node.isExpandable ? node.path : 'Double-click to edit value'}
                      className="truncate text-lavray-text cursor-text"
                    >
                      {node.isExpandable
                        ? Array.isArray(node.value)
                          ? `[${node.childCount}]`
                          : `{${node.childCount}}`
                        : JSON.stringify(node.value)}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1 shrink-0 text-[10px]">
                  <button
                    type="button"
                    onClick={() => onCopy(node.path, 'JSONPath copied')}
                    title={`Copy JSONPath: ${node.path}`}
                    className="rounded px-1 text-lavray-muted hover:bg-lavray-elevated hover:text-lavray-text"
                  >
                    Path
                  </button>
                  <button
                    type="button"
                    onClick={() => onCopy(JSON.stringify(node.value, null, 2), 'Node copied')}
                    title="Copy subtree JSON"
                    className="rounded p-0.5 text-lavray-muted hover:bg-lavray-elevated hover:text-lavray-text"
                  >
                    <Copy className="h-3 w-3" />
                  </button>
                  {node.isExpandable && !Array.isArray(node.value) && (
                    <button
                      type="button"
                      onClick={() => {
                        const key = `newKey${node.childCount + 1}`;
                        const ptr = `${node.pointer}/${key}`;
                        onChange(setAtPointer(data, ptr, 'value'));
                        setExpanded((prev) => new Set(prev).add(node.path));
                      }}
                      title="Add property"
                      className="rounded p-0.5 text-lavray-muted hover:bg-lavray-elevated hover:text-lavray-success"
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  )}
                  {node.pointer && (
                    <button
                      type="button"
                      onClick={() => onChange(setAtPointer(data, node.pointer, undefined, true))}
                      title="Delete node"
                      className="rounded p-0.5 text-lavray-muted hover:bg-lavray-elevated hover:text-lavray-danger"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <div className="text-[10.5px] text-lavray-muted">
        Showing {visibleNodes.length} of {flatNodes.length} expanded rows (virtualized). Double-click leaf values to edit.
      </div>
    </div>
  );
};
