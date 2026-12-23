/** Tablodaki bir durak: satır, hücre ve hücre içindeki sıra. */
export interface Stop {
  row: number;
  cell: number;
  item: number;
}

/**
 * Lead tablosunda ok tuşlarının gideceği durak; gidecek yer yoksa `null`. `count(row, cell)` o hücredeki tıklanabilir
 * öğe sayısıdır. ↑↓ aynı sütunda kalır, o sütunda öğesi olmayan satırı (ör. telefonsuz lead) atlar; ←→ satırın içinde
 * gezer ve satır sonunda durur. Home/End satırın, Ctrl ile tablonun başına ve sonuna gider. Sağdan sola yazılan dilde
 * ← ileri, → geridir.
 */
export function nextStop(
  at: Stop,
  key: string,
  {
    rows,
    cells,
    count,
    ctrl = false,
    rtl = false,
  }: {
    rows: number;
    cells: number;
    count: (row: number, cell: number) => number;
    ctrl?: boolean;
    rtl?: boolean;
  },
): Stop | null {
  /** `cell`den başlayıp `step` yönünde ilk dolu hücre; ileri giderken ilk, geri giderken son öğesi. */
  const inRow = (row: number, cell: number, step: 1 | -1): Stop | null => {
    for (let c = cell; c >= 0 && c < cells; c += step) {
      const n = count(row, c);
      if (n > 0) return { row, cell: c, item: step > 0 ? 0 : n - 1 };
    }
    return null;
  };
  const inColumn = (step: 1 | -1): Stop | null => {
    for (let r = at.row + step; r >= 0 && r < rows; r += step) {
      const n = count(r, at.cell);
      if (n > 0) return { row: r, cell: at.cell, item: Math.min(at.item, n - 1) };
    }
    return null;
  };
  const sideways = (step: 1 | -1): Stop | null => {
    const item = at.item + step;
    return item >= 0 && item < count(at.row, at.cell) ? { ...at, item } : inRow(at.row, at.cell + step, step);
  };

  if (ctrl) {
    if (key === "Home") return inRow(0, 0, 1);
    if (key === "End") return inRow(rows - 1, cells - 1, -1);
    return null;
  }
  switch (key) {
    case "ArrowDown":
      return inColumn(1);
    case "ArrowUp":
      return inColumn(-1);
    case "ArrowRight":
      return sideways(rtl ? -1 : 1);
    case "ArrowLeft":
      return sideways(rtl ? 1 : -1);
    case "Home":
      return inRow(at.row, 0, 1);
    case "End":
      return inRow(at.row, cells - 1, -1);
    default:
      return null;
  }
}
