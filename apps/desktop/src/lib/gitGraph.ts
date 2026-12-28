// Each lane points at the next ancestor expected in Git's child-before-parent order.
interface Lane { id: string; color: number }
interface Edge { from: number; to: number; color: number }

export function layoutHistory<T extends { id: string; parents: string[] }>(commits: T[]) {
  let lanes: Lane[] = [];
  let nextColor = 0;
  return commits.map(entry => {
    const incoming = lanes.findIndex(lane => lane.id === entry.id);
    const column = incoming < 0 ? lanes.length : incoming;
    const color = lanes[column]?.color ?? nextColor++;
    const before = lanes;
    const incomingColors = before.map(lane => lane.color);
    lanes = before.filter(lane => lane.id !== entry.id);
    const edges: Edge[] = [];
    for (const [index, id] of entry.parents.entries()) {
      let to = lanes.findIndex(lane => lane.id === id);
      if (to < 0) {
        to = index === 0 ? column : lanes.length;
        lanes.splice(to, 0, { id, color: index === 0 ? color : nextColor++ });
      }
      // Keep the main line's color when a side branch reached the same parent first.
      if (index === 0 && column < before.indexOf(lanes[to])) lanes[to].color = color;
      edges.push({ from: column, to, color: index === 0 ? color : lanes[to].color });
    }
    // Pass unrelated branches through this row, closing gaps when lanes join.
    before.forEach((lane, from) => {
      if (from !== column) edges.push({ from, to: lanes.indexOf(lane), color: incomingColors[from] });
    });
    return { entry, column, color, incoming: incoming >= 0, edges, width: Math.max(column + 1, before.length, lanes.length) };
  });
}
