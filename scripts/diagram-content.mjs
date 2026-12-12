// Read from an already validated Reader diagram. Keep layout and markup in the renderer.
export function diagramRelations(diagram) {
  const labels = new Map(diagram.nodes.map(node => [node.id, node.label]));
  return diagram.edges.map(({ from, to, label, refs }) => ({
    from: labels.get(from),
    to: labels.get(to),
    label,
    refs,
  }));
}

export function diagramTable(diagram, categoryHeading) {
  if (diagram.type === "comparison") return { columns: diagram.columns, rows: diagram.rows };
  if (diagram.type === "bars") {
    return {
      columns: [categoryHeading, diagram.unit],
      rows: diagram.items.map(({ label, value, refs }) => ({ cells: [label, value], refs })),
    };
  }
  return null;
}
