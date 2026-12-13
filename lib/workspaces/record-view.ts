export const layouts = ['Table', 'Board', 'Focus'] as const;
export type Layout = typeof layouts[number];
export const stages = ['To review', 'Flagged', 'Reviewed'] as const;
export type Stage = typeof stages[number];

export function layoutKey(org:string, user:string, entity:string) {
  return 'workspace-layout:v1:' + JSON.stringify([org,user,entity]);
}

export function readLayout(key:string): Layout {
  if (key) {
    try {
      const value = localStorage.getItem(key);
      return layouts.find(layout => layout === value) ?? 'Table';
    } catch { /* Storage may be disabled. */ }
  }
  return 'Table';
}

// Indexes refer to the original response, never a filtered or sorted position.
export function nextPending(ids:number[], current:number, marks:Record<number,Stage>) {
  const start = ids.indexOf(current) + 1;
  return [...ids.slice(start), ...ids.slice(0,start)]
    .find(id => !marks[id] || marks[id] === 'To review');
}

// A current presentation instruction takes priority over a saved device default.
export function requestedLayout(prompt:string): Layout | undefined {
  if (/\b(table|tabular|spreadsheet)\b/i.test(prompt)) return 'Table';
  if (/\b(review board|board view|kanban)\b/i.test(prompt)) return 'Board';
  if (/\b(focus (view|mode)|one (record|row) at a time)\b/i.test(prompt)) return 'Focus';
}
