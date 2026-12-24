/* DataTable – universelle Tabellen-Komponente für alle Bericht-Typen
 * Natives HTML-Table, kein Framework-overhead.
 * Props sind rein objektorientiert – kein TypeScript-as-Syntax.
 */

function DataTable({ headers, rows, selectable = false, onRowSelect, stickyFirstRow = false }) {
  const sortableHeaders = headers.map((h, i) => ({
    ...h,
    onClick: () => onRowSelect?.(i)
  }))

  return (
    <table className="data-table" aria-label="Report-Datenübersicht">
      <thead>
        <tr>
          {sortableHeaders.map((header, i) => (
            <th
              key={i}
              className={stickyFirstRow && i === 0 ? 'sticky-first' : ''}
              onClick={header.onClick}
            >
              {header.label}
              {header.onClick && <svg className="sort-icon" width="12" height="12" viewBox="0 0 12 12" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M2 2l8 8L2 12" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
              </svg>}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, rowIndex) => (
          <tr
            key={rowIndex}
            className="data-row"
            onClick={selectable && onRowSelect ? () => onRowSelect(rowIndex) : undefined}
            role="row"
          >
            {headers.map((header, cellIndex) => (
              <td key={cellIndex} className="data-cell">
                {header.format ? header.format(rows[rowIndex][cellIndex]) : rows[rowIndex][cellIndex]}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export default DataTable