/* File type dispatch. A file name is not trusted for its content type, only for the extension:
 * Health Sync names its exports clearly, and a .csv that is really HTML comes back as 'unknown'
 * with a preview rather than as a half-imported day. */
import { parseHealthCsv } from './health-csv.js'
import { parseFit } from './fit.js'
import { parseGpx } from './gpx.js'
import { parseTcx } from './tcx.js'
import { parseKml } from './kml.js'

export const HEALTH_EXTENSIONS = new Set(['csv', 'fit', 'gpx', 'tcx', 'kml'])

export const extensionOf = name => String(name || '').split('.').pop().toLowerCase()

export async function parseFile({ name, buffer, tz = 'UTC', modifiedAt = null }) {
  const ext = extensionOf(name)
  if (!HEALTH_EXTENSIONS.has(ext)) {
    return { kind: 'unknown', samples: [], workouts: [], preview: `.${ext} is not a Health Sync export` }
  }
  try {
    if (ext === 'csv') return parseHealthCsv(buffer.toString('utf8'), { tz, fileName: name, modifiedAt })
    if (ext === 'fit') return await parseFit(buffer, { tz, fileName: name })
    if (ext === 'gpx') return parseGpx(buffer.toString('utf8'), { tz, fileName: name })
    if (ext === 'tcx') return parseTcx(buffer.toString('utf8'), { tz, fileName: name })
    if (ext === 'kml') return parseKml(buffer.toString('utf8'), { tz, fileName: name })
  } catch (err) {
    return { kind: 'unknown', samples: [], workouts: [], preview: `${ext} parse failed: ${err.message}` }
  }
  return { kind: 'unknown', samples: [], workouts: [], preview: 'unsupported file' }
}
