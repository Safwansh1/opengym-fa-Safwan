/* ReportChart – wiederverwendbarer Diagramm-Baustein für Tag/Woche/Monat/Jahr
 * Nutzt simples SVG, keine externen Dependencies.
 * Props werden direkt übergeben, kein TypeScript-‘as’-Syntax.
 */

function ReportChart({ data, period, chartType, height = 200, width = 300 }) {
  if (!data?.length) {
    return <div>Keine Daten verfügbar</div>
  }

  const margin = { top: 20, right: 20, bottom: 40, left: 50 }
  const innerWidth = width - margin.left - margin.right
  const innerHeight = height - margin.top - margin.right

  const x = d3 => d3.scaleBand().domain(data.map(d => d.label)).range([0, innerWidth])
  const y = d3 => d3.scaleLinear().domain([0, d3.max(data, d => d.value)]).range([innerHeight, 0])

  const svg = `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
    <g transform="translate(${margin.left},${margin.top})">
      ${chartType === 'bar'
        ? data.map((d, i) =>
            `<rect x="${x(d)}" width="${x.bandwidth()}" height="${innerHeight - y(d)}" fill="var(--acc)" y="${y(d)}" />
             <text x="${x(d) + x.bandwidth() / 2}" y="${innerHeight + 15}" text-anchor="middle" font-size="10" fill="var(--label-dim)">${d.value}</text>`
          .join('')
        : ''}
      ${chartType === 'line'
        ? data.map((d, i) => {
            const xPos = x(d.label) + x.bandwidth() / 2
            const yPos = y(d.value)
            return i === 0 ? `<circle cx="${xPos}" cy="${yPos}" r="3" fill="var(--acc)" />` : ''
          .join('')
        : ''}
      ${chartType === 'gauge'
        ? `<circle cx="${innerWidth / 2 + margin.left}" cy="${innerHeight / 2 + margin.top}" r="${Math.min(innerWidth, innerHeight) * 0.4}" fill="none" stroke="var(--acc)" stroke-width="8" />
           <text x="${innerWidth / 2 + margin.left}" y="${innerHeight / 2 + margin.top + 20}" text-anchor="middle" font-size="12" fill="var(--label)">${data[0]?.value ?? 0}</text>`
        : ''}
    </g>
  </svg>`

  return <div dangerouslySetInnerHTML={{ __html: svg }} />
}

export default ReportChart