const intensities = [
  [3, 2, 1, 0, 0],
  [2, 3, 2, 1, 0],
  [1, 2, 3, 2, 1],
  [0, 1, 2, 3, 2],
  [0, 0, 1, 2, 3],
];

export function Heatmap() {
  return (
    <figure>
      <figcaption>Sample trail heatmap</figcaption>
      <div
        className="heatmap"
        role="img"
        aria-label="Example: darkest cells trace the diagonal from start to summit"
      >
        {intensities.flatMap((row, r) =>
          row.map((level, c) => (
            <span key={`${r},${c}`} data-level={level} aria-hidden="true" />
          ))
        )}
      </div>
    </figure>
  );
}
