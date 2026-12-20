export const teamExamples = [
  ['Leadership', 'Policy count by product', 'Show active policy count by product as a bar chart only.'],
  ['Finance', 'Premium by branch', 'Show total written premium for active policies by branch as a table only.'],
  ['Operations', 'Individual policy records', 'List individual active policies as a table only.'],
  ['Sales', 'Policies by manager', 'Show active policy count by relationship manager as a donut chart only.'],
] as const;

export type TeamName = typeof teamExamples[number][0];
export const teamPreferenceKey = 'morph:demo-team:v1';

export function teamRequest(team: TeamName) {
  const view = {
    Leadership: 'count policies by product in a bar chart',
    Finance: 'show total written premium by branch in a grouped table',
    Operations: 'list individual policies in a table',
    Sales: 'count policies by relationship manager in a donut chart',
  }[team];
  return `Keep all current filters and ${view} for ${team}.`;
}

export function preferredTeam(value:string|null) {
  return teamExamples.find(([name])=>name===value);
}
